import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import sharp from "sharp";

import { createAdminClient } from "@/lib/supabase/admin";
import { isValidFaceEmbedding, isValidFaceRegion, isValidGalleryPhotoStorageKey, type FaceRegion } from "@/lib/face-search/validation";

export const maxDuration = 60;

type FaceJob = {
  id: string;
  studio_id: string;
  gallery_id: string;
  photo_id: string | null;
  consent_id: string | null;
  job_type: string;
  status: string;
  attempts: number;
  max_attempts: number;
  input_metadata: Record<string, unknown> | null;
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

function isFaceJob(value: unknown): value is FaceJob {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const job = value as Record<string, unknown>;
  return typeof job.id === "string"
    && typeof job.studio_id === "string"
    && typeof job.gallery_id === "string"
    && typeof job.job_type === "string"
    && typeof job.status === "string"
    && typeof job.attempts === "number"
    && typeof job.max_attempts === "number";
}

function sameFaceRegion(left: unknown, right: unknown) {
  if (!left || typeof left !== "object" || Array.isArray(left)
    || !right || typeof right !== "object" || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return ["x", "y", "width", "height"].every((key) =>
    typeof a[key] === "number"
    && typeof b[key] === "number"
    && Math.abs((a[key] as number) - (b[key] as number)) < 0.000001
  );
}

async function readResponseTextLimited(response: Response, maxBytes: number): Promise<string> {
  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (!Number.isFinite(parsedLength) || parsedLength < 0 || parsedLength > maxBytes) {
      throw new Error("Face provider response exceeds the allowed size.");
    }
  }

  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("Face provider response exceeded the size limit.");
        throw new Error("Face provider response exceeds the allowed size.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  const workerSecret = process.env.FACE_PROCESSING_WORKER_SECRET;
  if (!workerSecret) return response({ success: false, error: "Face worker is not configured." }, 503);
  if (!secretMatches(request, workerSecret)) return response({ success: false, error: "Unauthorized." }, 401);

  const admin = createAdminClient();
  const { error: expiryError } = await admin.rpc("expire_face_search_consents");
  if (expiryError) {
    console.error("Expired face consent cleanup failed:", expiryError);
    return response({ success: false, error: "Unable to apply expired face-search consent cleanup." }, 500);
  }

  const providerUrl = process.env.FACE_EMBEDDING_PROVIDER_URL;
  const providerToken = process.env.FACE_EMBEDDING_PROVIDER_TOKEN;
  let providerEndpoint: URL | null = null;
  try {
    if (providerUrl) providerEndpoint = new URL(providerUrl);
  } catch {
    return response({ success: false, error: "Face embedding provider URL is invalid." }, 503);
  }
  if (providerEndpoint && providerEndpoint.protocol !== "https:") {
    return response({ success: false, error: "Face embedding provider must use HTTPS." }, 503);
  }
  const modelName = process.env.FACE_EMBEDDING_MODEL_NAME?.trim();
  const modelVersion = process.env.FACE_EMBEDDING_MODEL_VERSION?.trim();
  if (!providerUrl || !providerToken || !modelName || !modelVersion) {
    return response({ success: false, error: "Face embedding provider URL, token, model name and model version must be configured explicitly." }, 503);
  }

  let job: FaceJob | null = null;

  try {
    const { error: recoveryError } = await admin.rpc("recover_stale_face_search_jobs");
    if (recoveryError) {
      console.error("Stale face job recovery failed:", recoveryError);
      return response({ success: false, error: "Unable to recover expired face-processing jobs." }, 500);
    }

    const { data: claimed, error: claimError } = await admin.rpc("claim_face_search_job");
    if (claimError) {
      console.error("Face job claim failed:", claimError);
      return response({ success: false, error: "Unable to claim a face-processing job." }, 500);
    }

    const candidate = Array.isArray(claimed) ? claimed[0] : claimed;
    if (!candidate) return response({ success: true, processed: false, message: "No eligible jobs are queued." });
    if (!isFaceJob(candidate)) {
      console.error("Face job claim returned an invalid row.");
      return response({ success: false, error: "The claimed job is invalid." }, 500);
    }
    job = candidate;
    const activeJob = candidate;

    if (activeJob.job_type !== "generate_embeddings" || !activeJob.photo_id || !activeJob.consent_id) {
      await admin.from("face_search_jobs").update({
        status: "failed",
        error_code: "unsupported_job_type",
        error_message: "This worker only processes explicitly selected face-embedding jobs.",
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", activeJob.id).eq("status", "processing");
      return response({ success: false, processed: true, jobId: activeJob.id, error: "Unsupported face-processing job type." }, 409);
    }

    const { data: consent, error: consentError } = await admin
      .from("face_search_consents")
      .select("id, consent_status, expires_at")
      .eq("id", activeJob.consent_id)
      .eq("studio_id", activeJob.studio_id)
      .eq("gallery_id", activeJob.gallery_id)
      .maybeSingle();

    if (consentError || !consent || consent.consent_status !== "granted"
      || (consent.expires_at && new Date(consent.expires_at).getTime() <= Date.now())) {
      await admin.from("face_search_jobs").update({
        status: "cancelled",
        error_code: "consent_unavailable",
        error_message: "Consent is missing, withdrawn or expired.",
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", activeJob.id).eq("status", "processing");
      return response({ success: false, processed: true, jobId: activeJob.id, error: "Consent is no longer active." }, 409);
    }

    const { data: photo, error: photoError } = await admin
      .from("photos")
      .select("storage_key, mime_type, processing_status")
      .eq("id", activeJob.photo_id)
      .eq("studio_id", activeJob.studio_id)
      .eq("gallery_id", activeJob.gallery_id)
      .maybeSingle();

    if (photoError || !photo || photo.processing_status !== "ready" || !photo.storage_key) {
      throw new Error("The source photo is unavailable or not ready.");
    }
    if (!isValidGalleryPhotoStorageKey(photo.storage_key, activeJob.studio_id, activeJob.gallery_id)) {
      throw new Error("The source photo storage path is outside the selected gallery.");
    }

    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!photo.mime_type || !allowedTypes.has(photo.mime_type)) {
      throw new Error("The source photo format is not supported.");
    }

    const { data: imageBlob, error: downloadError } = await admin.storage
      .from("photo-originals")
      .download(photo.storage_key);
    if (downloadError || !imageBlob) throw new Error("Unable to read the private source photo.");
    if (imageBlob.size <= 0 || imageBlob.size > 25 * 1024 * 1024) {
      throw new Error("The source photo exceeds the worker size limit.");
    }

    const faceRegion = activeJob.input_metadata?.face_region;
    if (!isValidFaceRegion(faceRegion)) {
      throw new Error("The job does not contain a manually selected face region.");
    }

    // Crop the selected region on our server before sending anything to the provider.
    // The provider never receives pixels outside the photographer-approved rectangle.
    const sourceBuffer = Buffer.from(await imageBlob.arrayBuffer());
    const sourceImage = sharp(sourceBuffer, {
      limitInputPixels: 40_000_000,
      failOn: "error",
    });
    const sourceMetadata = await sourceImage.metadata();
    const expectedFormat = photo.mime_type === "image/jpeg"
      ? "jpeg"
      : photo.mime_type === "image/png"
        ? "png"
        : "webp";
    if (sourceMetadata.format !== expectedFormat) {
      throw new Error("The source photo content does not match its recorded image type.");
    }
    const { data: orientedImage, info: orientedInfo } = await sharp(sourceBuffer, {
      limitInputPixels: 40_000_000,
      failOn: "error",
    })
      .rotate()
      .toBuffer({ resolveWithObject: true });

    const left = Math.max(0, Math.min(orientedInfo.width - 1, Math.floor(faceRegion.x * orientedInfo.width)));
    const top = Math.max(0, Math.min(orientedInfo.height - 1, Math.floor(faceRegion.y * orientedInfo.height)));
    const cropWidth = Math.min(orientedInfo.width - left, Math.max(1, Math.ceil(faceRegion.width * orientedInfo.width)));
    const cropHeight = Math.min(orientedInfo.height - top, Math.max(1, Math.ceil(faceRegion.height * orientedInfo.height)));

    if (cropWidth < 32 || cropHeight < 32) {
      throw new Error("The selected face region is too small. Select a larger rectangle.");
    }

    const croppedFace = await sharp(orientedImage)
      .extract({ left, top, width: cropWidth, height: cropHeight })
      .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();

    // Recheck immediately before the external transfer. This cannot cancel a request
    // already in flight, but avoids sending the crop if consent changed during download/cropping.
    const { data: consentBeforeProvider, error: consentBeforeProviderError } = await admin
      .from("face_search_consents")
      .select("consent_status, expires_at")
      .eq("id", activeJob.consent_id)
      .eq("studio_id", activeJob.studio_id)
      .eq("gallery_id", activeJob.gallery_id)
      .maybeSingle();

    if (consentBeforeProviderError || !consentBeforeProvider
      || consentBeforeProvider.consent_status !== "granted"
      || (consentBeforeProvider.expires_at
        && new Date(consentBeforeProvider.expires_at).getTime() <= Date.now())) {
      throw new Error("Consent was withdrawn or expired before provider processing.");
    }

    const providerResponse = await fetch(providerEndpoint!.toString(), {
      method: "POST",
      redirect: "error",
      headers: {
        "Authorization": "Bearer " + providerToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        image_base64: croppedFace.toString("base64"),
        mime_type: "image/jpeg",
        face_region: { x: 0, y: 0, width: 1, height: 1 },
        model: `${modelName}-${modelVersion}`,
        embedding_dimensions: 512,
      }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });

    if (!providerResponse.ok) {
      throw new Error("Face provider returned HTTP " + providerResponse.status + ".");
    }

    const providerBody = await readResponseTextLimited(providerResponse, 64 * 1024);

    let providerData: unknown;
    try {
      providerData = JSON.parse(providerBody);
    } catch {
      throw new Error("Face provider returned invalid JSON.");
    }
    if (!providerData || typeof providerData !== "object" || Array.isArray(providerData)) {
      throw new Error("Face provider returned an invalid response.");
    }
    const result = providerData as Record<string, unknown>;
    if (!isValidFaceEmbedding(result.embedding)) throw new Error("Face provider must return exactly 512 finite embedding values.");

    const quality = typeof result.quality_score === "number" && Number.isFinite(result.quality_score)
      ? Math.max(0, Math.min(1, result.quality_score))
      : null;

    // Reuse an embedding for this exact consent and selected region if a prior attempt
    // saved it before a transient grouping or job-status failure.
    let savedEmbedding: { id: string } | null = null;

    // Allocate the photo-wide face_index with bounded retries. Two workers can
    // process different consenting subjects in the same photo concurrently.
    for (let allocationAttempt = 0; allocationAttempt < 5 && !savedEmbedding; allocationAttempt += 1) {
      const { data: existingEmbeddings, error: existingEmbeddingError } = await admin
        .from("face_embeddings")
        .select("id, consent_id, face_index, face_region")
        .eq("studio_id", activeJob.studio_id)
        .eq("gallery_id", activeJob.gallery_id)
        .eq("photo_id", activeJob.photo_id);

      if (existingEmbeddingError) throw new Error("Unable to check for a previously saved embedding.");

      const sameRegion = (existingEmbeddings ?? []).find((item) =>
        item.consent_id === activeJob.consent_id
        && sameFaceRegion(item.face_region, faceRegion)
      );

      if (sameRegion) {
        savedEmbedding = { id: sameRegion.id };
        break;
      }

      const usedIndexes = new Set((existingEmbeddings ?? []).map((item) => item.face_index));
      let faceIndex = 0;
      while (usedIndexes.has(faceIndex) && faceIndex < 100) faceIndex += 1;
      if (faceIndex >= 100) throw new Error("This photo already has the maximum number of selected faces.");

      // The database RPC rechecks consent and job state before inserting.
      const { error: saveError } = await admin.rpc("save_face_embedding_for_job", {
        p_job_id: activeJob.id,
        p_embedding: "[" + result.embedding.join(",") + "]",
        p_face_index: faceIndex,
        p_face_region: faceRegion,
        p_quality_score: quality,
        p_model_name: modelName,
        p_model_version: modelVersion,
      });

      if (saveError) {
        if (saveError.code === "23505" || /duplicate key|unique constraint/i.test(saveError.message ?? "")) {
          continue;
        }
        throw new Error(saveError.message || "Unable to save the face embedding.");
      }

      const { data: saved, error: embeddingLookupError } = await admin
        .from("face_embeddings")
        .select("id")
        .eq("studio_id", activeJob.studio_id)
        .eq("gallery_id", activeJob.gallery_id)
        .eq("photo_id", activeJob.photo_id)
        .eq("consent_id", activeJob.consent_id)
        .eq("face_index", faceIndex)
        .maybeSingle();

      if (embeddingLookupError || !saved) {
        throw new Error("Embedding was saved but could not be located for grouping.");
      }
      savedEmbedding = saved;
    }

    if (!savedEmbedding) {
      throw new Error("Unable to allocate a unique face index after concurrent processing.");
    }

    const { error: groupingError } = await admin.rpc("assign_face_embedding_to_group", {
      p_embedding_id: savedEmbedding.id,
      p_max_cosine_distance: 0.35,
    });
    if (groupingError) throw new Error(groupingError.message || "Unable to assign the face to a group.");

    const { error: completeError } = await admin.rpc("complete_face_embedding_job", {
      p_job_id: activeJob.id,
    });
    if (completeError) throw new Error(completeError.message || "Consent was withdrawn before the job could be completed.");

    return response({ success: true, processed: true, jobId: activeJob.id, message: "Selected face processed and grouped." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown worker error.";
    console.error("Face processing worker failed:", job?.id, message);
    if (job) {
      const { data: latestConsent } = job.consent_id
        ? await admin.from("face_search_consents")
            .select("consent_status, expires_at")
            .eq("id", job.consent_id)
            .eq("studio_id", job.studio_id)
            .eq("gallery_id", job.gallery_id)
            .maybeSingle()
        : { data: null };
      const consentStillActive = latestConsent?.consent_status === "granted"
        && (!latestConsent.expires_at || new Date(latestConsent.expires_at).getTime() > Date.now());
      const retry = consentStillActive && job.attempts < job.max_attempts;
      await admin.from("face_search_jobs").update({
        status: consentStillActive ? (retry ? "queued" : "failed") : "cancelled",
        error_code: consentStillActive ? "processing_failed" : "consent_unavailable",
        error_message: consentStillActive ? message.slice(0, 500) : "Consent was withdrawn or expired while this job was running.",
        scheduled_at: new Date(Date.now() + Math.min(15, 2 ** job.attempts) * 60_000).toISOString(),
        completed_at: retry && consentStillActive ? null : new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", job.id).eq("status", "processing");
    }
    return response({ success: false, processed: !!job, jobId: job?.id ?? null, error: "Face processing failed. The job was retried or marked failed." }, 500);
  }
}
