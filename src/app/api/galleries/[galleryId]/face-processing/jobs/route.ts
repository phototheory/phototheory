import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = ["owner", "admin", "photographer"] as const;

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
}

export async function GET(request: NextRequest, context: { params: Promise<{ galleryId: string }> }) {
  try {
    const { galleryId } = await context.params;
    if (!UUID_REGEX.test(galleryId)) return respond({ success: false, error: "Invalid gallery ID." }, 400);

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return respond({ success: false, error: "Authentication required." }, 401);

    const { data: gallery, error: galleryError } = await supabase
      .from("galleries").select("id, studio_id, status").eq("id", galleryId).maybeSingle();
    if (galleryError) {
      console.error("Face job gallery lookup failed:", galleryError);
      return respond({ success: false, error: "Unable to verify gallery access." }, 500);
    }
    if (!gallery) return respond({ success: false, error: "Gallery not found." }, 404);

    const { membership, error: membershipError } = await lookupActiveStudioMembership(supabase, user.id, gallery.studio_id);
    if (membershipError) {
      console.error("Face job membership lookup failed:", membershipError);
      return respond({ success: false, error: "Unable to verify studio access." }, 500);
    }
    if (!membership) return respond({ success: false, error: "Gallery not found." }, 404);
    if (!ROLES.includes(membership.role as (typeof ROLES)[number])) {
      return respond({ success: false, error: "You are not authorized to view face-processing jobs." }, 403);
    }

    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "30");
    const limit = Number.isInteger(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 30;
    const admin = createAdminClient();
    const { data: jobs, error: jobsError } = await admin
      .from("face_search_jobs")
      .select("id, photo_id, consent_id, job_type, status, attempts, max_attempts, error_code, scheduled_at, started_at, completed_at, created_at, updated_at")
      .eq("studio_id", gallery.studio_id)
      .eq("gallery_id", gallery.id)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (jobsError) {
      console.error("Face job listing failed:", jobsError);
      return respond({ success: false, error: "Unable to load face-processing jobs." }, 500);
    }

    const { data: groups, error: groupsError } = await admin
      .from("face_groups")
      .select("id, group_label, representative_photo_id, face_count, group_status, confidence_score, created_at, updated_at")
      .eq("studio_id", gallery.studio_id)
      .eq("gallery_id", gallery.id)
      .order("created_at", { ascending: true })
      .limit(200);

    if (groupsError) {
      console.error("Face group listing failed:", groupsError);
      return respond({ success: false, error: "Unable to load face groups." }, 500);
    }

    const safeJobs = (jobs ?? []).map((job) => ({
      ...job,
      error_message: job.status === "failed"
        ? "Processing failed. Please check the provider configuration or retry."
        : job.status === "cancelled"
          ? "Processing was cancelled because consent is no longer active."
          : null,
    }));

    return respond({ success: true, jobs: safeJobs, groups: groups ?? [] });
  } catch (error) {
    console.error("Face job GET failed:", error);
    return respond({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
