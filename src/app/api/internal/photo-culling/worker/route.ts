import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

import { analyzePhotoBuffer, hammingDistance, MAX_CULLING_IMAGE_BYTES } from "@/lib/photo-culling/analysis";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

type CullingJob = {
  id: string;
  studio_id: string;
  gallery_id: string;
  photo_id: string;
  requested_by: string | null;
  status: string;
  attempts: number;
  max_attempts: number;
};

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache" },
  });
}

function secretMatches(request: NextRequest, expected: string) {
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isCullingJob(value: unknown): value is CullingJob {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const job = value as Record<string, unknown>;
  return typeof job.id === "string"
    && typeof job.studio_id === "string"
    && typeof job.gallery_id === "string"
    && typeof job.photo_id === "string"
    && typeof job.status === "string"
    && typeof job.attempts === "number"
    && typeof job.max_attempts === "number";
}

function isValidOriginalKey(key: unknown, studioId: string, galleryId: string) {
  if (typeof key !== "string" || key.length > 512) return false;
  const prefix = studioId + "/" + galleryId + "/";
  if (!key.startsWith(prefix)) return false;
  const filename = key.slice(prefix.length);
  return filename.length > 0
    && filename.length <= 255
    && !filename.includes("/")
    && !filename.includes("\\")
    && !filename.includes("..")
    && !/[\u0000-\u001F\u007F]/.test(filename);
}

export async function POST(request: NextRequest) {
  const workerSecret = process.env.FACE_PROCESSING_WORKER_SECRET;
  if (!workerSecret) return response({ success: false, error: "Culling worker is not configured." }, 503);
  if (!secretMatches(request, workerSecret)) return response({ success: false, error: "Unauthorized." }, 401);

  const admin = createAdminClient();
  const { error: recoveryError } = await admin.rpc("recover_stale_photo_culling_jobs");
  if (recoveryError) {
    console.error("Stale photo culling job recovery failed:", recoveryError);
    return response({ success: false, error: "Unable to recover stale culling jobs." }, 500);
  }

  const { data: claimed, error: claimError } = await admin.rpc("claim_photo_culling_job");
  if (claimError) {
    console.error("Photo culling job claim failed:", claimError);
    return response({ success: false, error: "Unable to claim a culling job." }, 500);
  }

  const candidate = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!candidate) return response({ success: true, processed: false, message: "No queued culling jobs." });
  if (!isCullingJob(candidate)) {
    console.error("Photo culling claim returned an invalid row.");
    return response({ success: false, error: "Claimed culling job is invalid." }, 500);
  }

  const job = candidate;
  try {
    const { data: gallery, error: galleryError } = await admin
      .from("galleries")
      .select("id, studio_id, status")
      .eq("id", job.gallery_id)
      .eq("studio_id", job.studio_id)
      .maybeSingle();
    if (galleryError || !gallery || gallery.status === "archived") {
      throw new Error("The gallery is unavailable for culling.");
    }

    const { data: photo, error: photoError } = await admin
      .from("photos")
      .select("id, storage_key, mime_type, file_size_bytes, processing_status")
      .eq("id", job.photo_id)
      .eq("studio_id", job.studio_id)
      .eq("gallery_id", job.gallery_id)
      .maybeSingle();
    if (photoError || !photo || photo.processing_status !== "ready") {
      throw new Error("The source photo is unavailable or not ready.");
    }

    if (!isValidOriginalKey(photo.storage_key, job.studio_id, job.gallery_id)) {
      throw new Error("The source photo storage path is invalid.");
    }
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(photo.mime_type)
      || !Number.isSafeInteger(photo.file_size_bytes)
      || photo.file_size_bytes < 1
      || photo.file_size_bytes > MAX_CULLING_IMAGE_BYTES
    ) {
      throw new Error("The source photo format or size is not supported.");
    }

    const { data: file, error: downloadError } = await admin.storage
      .from("photo-originals")
      .download(photo.storage_key);
    if (downloadError || !file || file.size < 1 || file.size > MAX_CULLING_IMAGE_BYTES) {
      throw new Error("Unable to retrieve the original photo within the allowed size.");
    }

    const input = Buffer.from(await file.arrayBuffer());
    const analysis = await analyzePhotoBuffer(input, photo.mime_type);

    let duplicateOf: string | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;

    // Compare one database page at a time so memory use stays bounded for large galleries.
    scan: for (let offset = 0; ; offset += 500) {
      const { data: page, error: lookupError } = await admin
        .from("photo_culling_results")
        .select("photo_id, exact_hash, perceptual_hash")
        .eq("studio_id", job.studio_id)
        .eq("gallery_id", job.gallery_id)
        .order("photo_id", { ascending: true })
        .range(offset, offset + 499);
      if (lookupError) throw new Error("Unable to compare against existing gallery analyses.");

      for (const candidateResult of page ?? []) {
        if (candidateResult.photo_id === job.photo_id) continue;
        if (candidateResult.exact_hash === analysis.exactHash) {
          duplicateOf = candidateResult.photo_id;
          closestDistance = 0;
          break scan;
        }

        const distance = hammingDistance(candidateResult.perceptual_hash, analysis.perceptualHash);
        if (distance <= 4 && distance < closestDistance) {
          duplicateOf = candidateResult.photo_id;
          closestDistance = distance;
        }
      }

      if (!page || page.length < 500) break;
    }

    const { data: previous, error: previousError } = await admin
      .from("photo_culling_results")
      .select("decision")
      .eq("photo_id", job.photo_id)
      .eq("studio_id", job.studio_id)
      .eq("gallery_id", job.gallery_id)
      .maybeSingle();
    if (previousError) throw new Error("Unable to preserve the existing culling decision.");

    const { error: saveError } = await admin
      .from("photo_culling_results")
      .upsert({
        studio_id: job.studio_id,
        gallery_id: job.gallery_id,
        photo_id: job.photo_id,
        width: analysis.width,
        height: analysis.height,
        sharpness_score: analysis.sharpnessScore,
        exposure_score: analysis.exposureScore,
        resolution_score: analysis.resolutionScore,
        quality_score: analysis.qualityScore,
        flags: analysis.flags,
        exact_hash: analysis.exactHash,
        perceptual_hash: analysis.perceptualHash,
        duplicate_of_photo_id: duplicateOf,
        decision: previous?.decision ?? "undecided",
        analyzed_by: job.requested_by,
        analyzed_at: new Date().toISOString(),
      }, { onConflict: "photo_id" });
    if (saveError) throw new Error("Unable to save the culling analysis.");

    const { data: completedJob, error: completeError } = await admin
      .from("photo_culling_jobs")
      .update({
        status: "completed",
        error_message: null,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .eq("status", "processing")
      .select("id")
      .maybeSingle();
    if (completeError || !completedJob) {
      throw new Error("Analysis saved but the job status could not be completed.");
    }

    return response({ success: true, processed: true, jobId: job.id, photoId: job.photo_id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown culling worker error.";
    console.error("Photo culling worker failed:", job.id, message);
    const retry = job.attempts < job.max_attempts;
    const { error: retryError } = await admin.from("photo_culling_jobs").update({
      status: retry ? "queued" : "failed",
      error_message: message.slice(0, 500),
      started_at: null,
      completed_at: retry ? null : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", job.id).eq("status", "processing");
    if (retryError) {
      console.error("Unable to update failed photo culling job:", job.id, retryError);
    }
    return response({
      success: false,
      processed: true,
      jobId: job.id,
      retrying: retry,
      error: "Photo analysis failed. The job was retried or marked failed.",
    }, 500);
  }
}
