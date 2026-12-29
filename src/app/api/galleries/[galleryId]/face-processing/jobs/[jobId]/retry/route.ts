import { NextRequest, NextResponse } from "next/server";

import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = ["owner", "admin", "photographer"] as const;

type RouteContext = {
  params: Promise<{ galleryId: string; jobId: string }>;
};

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
}

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { galleryId, jobId } = await context.params;
    if (!UUID_REGEX.test(galleryId) || !UUID_REGEX.test(jobId)) {
      return respond({ success: false, error: "Invalid gallery or job ID." }, 400);
    }

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return respond({ success: false, error: "Authentication required." }, 401);
    }

    const { data: gallery, error: galleryError } = await supabase
      .from("galleries")
      .select("id, studio_id, status")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error("Face retry gallery lookup failed:", galleryError);
      return respond({ success: false, error: "Unable to verify gallery access." }, 500);
    }
    if (!gallery) return respond({ success: false, error: "Gallery not found." }, 404);
    if (gallery.status === "archived") {
      return respond({ success: false, error: "Archived galleries cannot retry face-processing jobs." }, 409);
    }

    const { membership, error: membershipError } = await lookupActiveStudioMembership(
      supabase,
      user.id,
      gallery.studio_id
    );
    if (membershipError) {
      console.error("Face retry membership lookup failed:", membershipError);
      return respond({ success: false, error: "Unable to verify studio access." }, 500);
    }
    if (!membership) return respond({ success: false, error: "Gallery not found." }, 404);
    if (!ROLES.includes(membership.role as (typeof ROLES)[number])) {
      return respond({ success: false, error: "You are not authorized to retry face-processing jobs." }, 403);
    }

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("retry_face_embedding_job", {
      p_job_id: jobId,
      p_studio_id: gallery.studio_id,
      p_gallery_id: gallery.id,
      p_requested_by: user.id,
    });

    if (error) {
      console.error("Face job retry failed:", error);
      const message = error.message ?? "";
      if (/Active, unexpired consent|Only failed|manual retry limit|photo is no longer available|Only selected-face/i.test(message)) {
        return respond({ success: false, error: message }, 409);
      }
      if (/Face-processing job not found/i.test(message)) {
        return respond({ success: false, error: "Face-processing job not found." }, 404);
      }
      return respond({ success: false, error: "Unable to retry this face-processing job." }, 500);
    }

    if (!data || typeof data !== "object" || Array.isArray(data) || data.success !== true || data.status !== "queued") {
      console.error("Face job retry returned an invalid response.");
      return respond({ success: false, error: "Unable to confirm that the job was queued." }, 500);
    }

    return respond({
      success: true,
      message: "Face-processing job queued for another attempt.",
      job: { id: data.job_id, status: data.status, manualRetryCount: data.manual_retry_count },
    });
  } catch (error) {
    console.error("Face job retry API failed:", error);
    return respond({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
