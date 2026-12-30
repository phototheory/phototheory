import { NextRequest, NextResponse } from "next/server";

import {
  hasStudioRole,
  lookupActiveStudioMembership,
} from "@/lib/auth/studio-membership";
import { analyzePhotoBuffer, hammingDistance, MAX_CULLING_IMAGE_BYTES } from "@/lib/photo-culling/analysis";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";


const WRITE_ROLES = ["owner", "admin", "photographer"];
const MAX_BATCH_SIZE = 4;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;

type RouteContext = {
  params: Promise<{ galleryId: string }>;
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function isValidOriginalKey(key: unknown, studioId: string, galleryId: string) {
  if (typeof key !== "string" || key.length > 512) return false;

  const prefix = `${studioId}/${galleryId}/`;
  if (!key.startsWith(prefix)) return false;

  const filename = key.slice(prefix.length);
  return (
    filename.length > 0 &&
    filename.length <= 255 &&
    !filename.includes("/") &&
    !filename.includes("\\") &&
    !filename.includes("..") &&
    !/[\u0000-\u001F\u007F]/.test(filename)
  );
}

async function getGalleryAccess(galleryId: string) {
  if (!UUID_REGEX.test(galleryId)) {
    return { response: jsonResponse({ success: false, error: "Invalid gallery ID." }, 400) };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { response: jsonResponse({ success: false, error: "Authentication required." }, 401) };
  }

  const { data: gallery, error: galleryError } = await supabase
    .from("galleries")
    .select("id, studio_id, status")
    .eq("id", galleryId)
    .maybeSingle();

  if (galleryError) {
    console.error("Photo culling gallery lookup failed:", galleryError);
    return { response: jsonResponse({ success: false, error: "Unable to verify gallery access." }, 500) };
  }

  if (!gallery) {
    return { response: jsonResponse({ success: false, error: "Gallery not found." }, 404) };
  }

  const { membership, error: membershipError } = await lookupActiveStudioMembership(
    supabase,
    user.id,
    gallery.studio_id
  );

  if (membershipError) {
    console.error("Photo culling membership lookup failed:", membershipError);
    return { response: jsonResponse({ success: false, error: "Unable to verify studio access." }, 500) };
  }

  if (!membership) {
    return { response: jsonResponse({ success: false, error: "Gallery not found." }, 404) };
  }

  return { supabase, user, gallery, membership };
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await getGalleryAccess(galleryId);
    if ("response" in access) return access.response;

    const { data, error } = await access.supabase
      .from("photo_culling_results")
      .select("photo_id, width, height, sharpness_score, exposure_score, resolution_score, quality_score, flags, duplicate_of_photo_id, decision, analyzed_at")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", galleryId)
      .order("quality_score", { ascending: true })
      .limit(2000);

    if (error) {
      console.error("Photo culling results lookup failed:", error);
      return jsonResponse({ success: false, error: "Unable to load culling results. Check that the photo culling migration has been applied." }, 500);
    }

    return jsonResponse({ success: true, results: data ?? [] });
  } catch (error) {
    console.error("Photo culling GET failed:", error);
    return jsonResponse({ success: false, error: "Internal server error." }, 500);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await getGalleryAccess(galleryId);
    if ("response" in access) return access.response;

    if (!hasStudioRole(access.membership, access.user.id, access.gallery.studio_id, WRITE_ROLES)) {
      return jsonResponse({ success: false, error: "You cannot run photo culling for this studio." }, 403);
    }

    if (access.gallery.status === "archived") {
      return jsonResponse({ success: false, error: "Archived galleries cannot be analyzed." }, 409);
    }

    const body = await parsePublicJsonBody(request, 8 * 1024);
    if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.photoIds)) {
      return jsonResponse({ success: false, error: "Provide a photoIds array." }, 400);
    }

    const photoIds = body.photoIds;
    if (
      photoIds.length < 1 ||
      photoIds.length > MAX_BATCH_SIZE ||
      photoIds.some((id) => typeof id !== "string" || !UUID_REGEX.test(id)) ||
      new Set(photoIds).size !== photoIds.length
    ) {
      return jsonResponse({ success: false, error: `Select between 1 and ${MAX_BATCH_SIZE} unique photos.` }, 400);
    }

    const { data: photos, error: photosError } = await access.supabase
      .from("photos")
      .select("id, studio_id, gallery_id, storage_key, mime_type, file_size_bytes, processing_status")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", galleryId)
      .eq("processing_status", "ready")
      .in("id", photoIds);

    if (photosError) {
      console.error("Photo culling photo lookup failed:", photosError);
      return jsonResponse({ success: false, error: "Unable to load selected photos." }, 500);
    }

    if (!photos || photos.length !== photoIds.length) {
      return jsonResponse({ success: false, error: "One or more selected photos are unavailable." }, 404);
    }

    const { data: previousResults, error: previousError } = await access.supabase
      .from("photo_culling_results")
      .select("photo_id, exact_hash, perceptual_hash, decision")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", galleryId)
      .limit(2000);

    if (previousError) {
      console.error("Photo culling duplicate lookup failed:", previousError);
      return jsonResponse({ success: false, error: "Unable to load existing culling results. Apply the photo culling migration first." }, 500);
    }

    const known = (previousResults ?? []).map((item) => ({
      photoId: item.photo_id as string,
      exactHash: item.exact_hash as string,
      perceptualHash: item.perceptual_hash as string,
    }));
    const decisions = new Map((previousResults ?? []).map((item) => [item.photo_id, item.decision]));
    const results: Record<string, unknown>[] = [];
    const failures: { photoId: string; error: string }[] = [];

    for (const photo of photos) {
      if (!isValidOriginalKey(photo.storage_key, access.gallery.studio_id, galleryId)) {
        failures.push({ photoId: photo.id, error: "Photo storage path is invalid." });
        continue;
      }

      if (
        !["image/jpeg", "image/png", "image/webp"].includes(photo.mime_type) ||
        !Number.isSafeInteger(photo.file_size_bytes) ||
        photo.file_size_bytes < 1 ||
        photo.file_size_bytes > MAX_CULLING_IMAGE_BYTES
      ) {
        failures.push({ photoId: photo.id, error: "Photo format or file size is not supported." });
        continue;
      }

      // Storage reads use the server-only admin client only after the authenticated
      // user's active membership and exact gallery/photo scope have been verified.
      const admin = createAdminClient();
      const { data: file, error: downloadError } = await admin.storage
        .from("photo-originals")
        .download(photo.storage_key);

      if (downloadError || !file || file.size > MAX_CULLING_IMAGE_BYTES) {
        failures.push({ photoId: photo.id, error: "Unable to retrieve the original photo." });
        continue;
      }

      try {
        const input = Buffer.from(await file.arrayBuffer());
        const analysis = await analyzePhotoBuffer(input, photo.mime_type);
        let duplicateOf: string | null = null;
        let closestDistance = Number.POSITIVE_INFINITY;

        for (const candidate of known) {
          if (candidate.photoId === photo.id) continue;
          if (candidate.exactHash === analysis.exactHash) {
            duplicateOf = candidate.photoId;
            closestDistance = 0;
            break;
          }
          const distance = hammingDistance(candidate.perceptualHash, analysis.perceptualHash);
          if (distance <= 4 && distance < closestDistance) {
            duplicateOf = candidate.photoId;
            closestDistance = distance;
          }
        }

        const row = {
          studio_id: access.gallery.studio_id,
          gallery_id: galleryId,
          photo_id: photo.id,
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
          decision: decisions.get(photo.id) ?? "undecided",
          analyzed_by: access.user.id,
          analyzed_at: new Date().toISOString(),
        };

        const { data: saved, error: saveError } = await access.supabase
          .from("photo_culling_results")
          .upsert(row, { onConflict: "photo_id" })
          .select("photo_id, width, height, sharpness_score, exposure_score, resolution_score, quality_score, flags, duplicate_of_photo_id, decision, analyzed_at")
          .single();

        if (saveError || !saved) {
          console.error("Photo culling result save failed:", photo.id, saveError);
          failures.push({ photoId: photo.id, error: "Unable to save this photo's analysis." });
          continue;
        }

        known.push({
          photoId: photo.id,
          exactHash: analysis.exactHash,
          perceptualHash: analysis.perceptualHash,
        });
        results.push(saved);
      } catch (error) {
        console.error("Photo culling analysis failed:", photo.id, error);
        failures.push({ photoId: photo.id, error: "This image could not be analyzed." });
      }
    }

    return jsonResponse({
      success: results.length > 0,
      processed: results.length,
      failed: failures.length,
      results,
      failures,
    }, failures.length > 0 ? 207 : 200);
  } catch (error) {
    console.error("Photo culling POST failed:", error);
    return jsonResponse({ success: false, error: "Internal server error." }, 500);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await getGalleryAccess(galleryId);
    if ("response" in access) return access.response;

    if (!hasStudioRole(access.membership, access.user.id, access.gallery.studio_id, WRITE_ROLES)) {
      return jsonResponse({ success: false, error: "You cannot update culling decisions." }, 403);
    }

    const body = await parsePublicJsonBody(request, 2 * 1024);
    if (
      !body ||
      Object.keys(body).length !== 2 ||
      typeof body.photoId !== "string" ||
      !UUID_REGEX.test(body.photoId) ||
      !["undecided", "keep", "reject"].includes(String(body.decision))
    ) {
      return jsonResponse({ success: false, error: "Invalid photo culling decision." }, 400);
    }

    const { data, error } = await access.supabase
      .from("photo_culling_results")
      .update({ decision: body.decision, updated_at: new Date().toISOString() })
      .eq("photo_id", body.photoId)
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", galleryId)
      .select("photo_id, decision")
      .maybeSingle();

    if (error) {
      console.error("Photo culling decision update failed:", error);
      return jsonResponse({ success: false, error: "Unable to save this decision." }, 500);
    }

    if (!data) {
      return jsonResponse({ success: false, error: "Analyze this photo before setting a decision." }, 404);
    }

    return jsonResponse({ success: true, result: data });
  } catch (error) {
    console.error("Photo culling PATCH failed:", error);
    return jsonResponse({ success: false, error: "Internal server error." }, 500);
  }
}
