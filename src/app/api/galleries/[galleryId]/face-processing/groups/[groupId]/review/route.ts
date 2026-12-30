import { NextRequest, NextResponse } from "next/server";

import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = ["owner", "admin", "photographer"] as const;
const REVIEW_STATUSES = ["needs_review", "reviewed"] as const;

type RouteContext = {
  params: Promise<{ galleryId: string; groupId: string }>;
};

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId, groupId } = await context.params;
    if (!UUID_REGEX.test(galleryId) || !UUID_REGEX.test(groupId)) {
      return respond({ success: false, error: "Invalid gallery or face-group ID." }, 400);
    }

    const body = await parsePublicJsonBody(request, 8 * 1024);
    if (!body || Object.keys(body).length !== 1
      || typeof body.reviewStatus !== "string"
      || !REVIEW_STATUSES.includes(body.reviewStatus as (typeof REVIEW_STATUSES)[number])) {
      return respond({ success: false, error: "Choose a valid face-group review status." }, 400);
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
      console.error("Face group review gallery lookup failed:", galleryError);
      return respond({ success: false, error: "Unable to verify gallery access." }, 500);
    }
    if (!gallery) return respond({ success: false, error: "Gallery not found." }, 404);
    if (gallery.status === "archived") {
      return respond({ success: false, error: "Archived galleries cannot update face-group reviews." }, 409);
    }

    const { membership, error: membershipError } = await lookupActiveStudioMembership(
      supabase,
      user.id,
      gallery.studio_id
    );
    if (membershipError) {
      console.error("Face group review membership lookup failed:", membershipError);
      return respond({ success: false, error: "Unable to verify studio access." }, 500);
    }
    if (!membership) return respond({ success: false, error: "Gallery not found." }, 404);
    if (!ROLES.includes(membership.role as (typeof ROLES)[number])) {
      return respond({ success: false, error: "You are not authorized to review face groups." }, 403);
    }

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("set_face_group_review_status", {
      p_group_id: groupId,
      p_studio_id: gallery.studio_id,
      p_gallery_id: gallery.id,
      p_reviewer_id: user.id,
      p_review_status: body.reviewStatus,
    });

    if (error) {
      console.error("Face group review update failed:", error);
      const message = error.message ?? "";
      if (/Active, unexpired consent|Face group not found|Face group is no longer available/i.test(message)) {
        return respond({ success: false, error: message }, 409);
      }
      return respond({ success: false, error: "Unable to update the face-group review status." }, 500);
    }

    if (!data || typeof data !== "object" || Array.isArray(data) || data.success !== true) {
      console.error("Face group review RPC returned an invalid response.");
      return respond({ success: false, error: "Unable to confirm the face-group review update." }, 500);
    }

    return respond({
      success: true,
      message: body.reviewStatus === "reviewed"
        ? "Face group marked as reviewed."
        : "Face group returned to review.",
      group: { id: data.group_id, reviewStatus: data.review_status, reviewedAt: data.reviewed_at },
    });
  } catch (error) {
    console.error("Face group review API failed:", error);
    return respond({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
