import { NextRequest, NextResponse } from "next/server";

import {
  hasStudioRole,
  lookupActiveStudioMembership,
} from "@/lib/auth/studio-membership";
import { consumePublicRateLimit } from "@/lib/public-gallery/rate-limit";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";


const WRITE_ROLES = ["owner", "admin", "photographer"];
const MAX_BATCH_SIZE = 4;
const RESULT_PAGE_SIZE = 500;
const MAX_TRACKED_JOB_IDS = 100;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;

type RouteContext = {
  params: Promise<{ galleryId: string }>;
};

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      ...extraHeaders,
    },
  });
}

async function enforceCullingRateLimit(
  request: NextRequest,
  userId: string,
  studioId: string
) {
  try {
    const token = `${studioId}:${userId}`;
    const minute = await consumePublicRateLimit({
      scope: "photo-culling-analysis-minute",
      token,
      request,
      limit: 6,
      windowSeconds: 60,
    });

    const result = minute.allowed
      ? await consumePublicRateLimit({
          scope: "photo-culling-analysis-hour",
          token,
          request,
          limit: 60,
          windowSeconds: 60 * 60,
        })
      : minute;

    if (result.allowed) return null;

    const retryAfter = Math.max(
      1,
      Math.ceil((new Date(result.resetAt).getTime() - Date.now()) / 1000)
    );
    return jsonResponse(
      {
        success: false,
        error: "Photo analysis is temporarily rate limited. Please wait before trying again.",
        retryAfterSeconds: retryAfter,
      },
      429,
      { "Retry-After": String(retryAfter) }
    );
  } catch (error) {
    console.error("Photo culling rate limit check failed:", error);
    return jsonResponse(
      { success: false, error: "Unable to verify the analysis rate limit. Please try again shortly." },
      503,
      { "Retry-After": "30" }
    );
  }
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

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await getGalleryAccess(galleryId);
    if ("response" in access) return access.response;

    const jobIdsValue = new URL(request.url).searchParams.get("jobIds");
    if (jobIdsValue !== null) {
      const jobIds = jobIdsValue.split(",");
      if (
        jobIds.length < 1 ||
        jobIds.length > MAX_TRACKED_JOB_IDS ||
        jobIds.some((id) => !UUID_REGEX.test(id))
      ) {
        return jsonResponse({ success: false, error: "Invalid culling job IDs." }, 400);
      }

      const { data: jobs, error: jobsError } = await access.supabase
        .from("photo_culling_jobs")
        .select("id, photo_id, status, attempts, error_message, created_at, completed_at")
        .eq("studio_id", access.gallery.studio_id)
        .eq("gallery_id", galleryId)
        .in("id", jobIds);

      if (jobsError) {
        console.error("Photo culling job lookup failed:", jobsError);
        return jsonResponse({ success: false, error: "Unable to load culling job status." }, 500);
      }

      return jsonResponse({ success: true, jobs: jobs ?? [] });
    }

    const offsetValue = new URL(request.url).searchParams.get("offset") ?? "0";
    const offset = Number(offsetValue);
    if (!/^\d+$/.test(offsetValue) || !Number.isSafeInteger(offset) || offset < 0) {
      return jsonResponse({ success: false, error: "Invalid results offset." }, 400);
    }

    const { data, error } = await access.supabase
      .from("photo_culling_results")
      .select("photo_id, width, height, sharpness_score, exposure_score, resolution_score, quality_score, flags, duplicate_of_photo_id, decision, analyzed_at")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", galleryId)
      .order("quality_score", { ascending: true })
      .order("photo_id", { ascending: true })
      .range(offset, offset + RESULT_PAGE_SIZE - 1);

    if (error) {
      console.error("Photo culling results lookup failed:", error);
      return jsonResponse({ success: false, error: "Unable to load culling results. Check that the photo culling migration has been applied." }, 500);
    }

    const results = data ?? [];
    const { data: activeJobs, error: activeJobsError } = await access.supabase
      .from("photo_culling_jobs")
      .select("id, photo_id")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", galleryId)
      .in("status", ["queued", "processing"])
      .order("created_at", { ascending: true })
      .limit(100);

    if (activeJobsError) {
      console.error("Active photo culling jobs lookup failed:", activeJobsError);
      return jsonResponse({ success: false, error: "Unable to load active photo analysis jobs." }, 500);
    }

    return jsonResponse({
      success: true,
      results,
      activeJobs: activeJobs ?? [],
      nextOffset: results.length === RESULT_PAGE_SIZE ? offset + RESULT_PAGE_SIZE : null,
    });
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

    const rateLimitResponse = await enforceCullingRateLimit(
      request,
      access.user.id,
      access.gallery.studio_id
    );
    if (rateLimitResponse) return rateLimitResponse;

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("enqueue_photo_culling_jobs", {
      p_studio_id: access.gallery.studio_id,
      p_gallery_id: galleryId,
      p_photo_ids: photoIds,
      p_requested_by: access.user.id,
    });

    if (error || !data || typeof data !== "object" || !Array.isArray(data.jobs)) {
      console.error("Photo culling job enqueue failed:", error);
      return jsonResponse({ success: false, error: "Unable to queue photo analysis. Verify the photo culling job migration has been applied." }, 500);
    }

    return jsonResponse({
      success: true,
      queued: data.inserted ?? 0,
      jobs: data.jobs,
      message: "Photo analysis has been queued.",
    }, 202);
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
