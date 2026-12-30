import { NextRequest, NextResponse } from "next/server";

import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = ["owner", "admin", "photographer"] as const;

type RouteContext = {
  params: Promise<{ galleryId: string; embeddingId: string }>;
};

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { galleryId, embeddingId } = await context.params;
    if (!UUID_REGEX.test(galleryId) || !UUID_REGEX.test(embeddingId)) {
      return respond({ success: false, error: "Invalid gallery or selected-face ID." }, 400);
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
      console.error("Selected-face removal gallery lookup failed:", galleryError);
      return respond({ success: false, error: "Unable to verify gallery access." }, 500);
    }
    if (!gallery) return respond({ success: false, error: "Gallery not found." }, 404);
    if (gallery.status === "archived") {
      return respond({ success: false, error: "Archived galleries cannot remove selected faces." }, 409);
    }

    const { membership, error: membershipError } = await lookupActiveStudioMembership(
      supabase,
      user.id,
      gallery.studio_id
    );
    if (membershipError) {
      console.error("Selected-face removal membership lookup failed:", membershipError);
      return respond({ success: false, error: "Unable to verify studio access." }, 500);
    }
    if (!membership) return respond({ success: false, error: "Gallery not found." }, 404);
    if (!ROLES.includes(membership.role as (typeof ROLES)[number])) {
      return respond({ success: false, error: "You are not authorized to remove selected faces." }, 403);
    }

    const admin = createAdminClient();
    const { data, error } = await admin.rpc("remove_selected_face_embedding", {
      p_embedding_id: embeddingId,
      p_studio_id: gallery.studio_id,
      p_gallery_id: gallery.id,
    });

    if (error) {
      console.error("Selected-face removal failed:", error);
      const message = error.message ?? "";
      if (/Active, unexpired consent|Selected face is no longer available/i.test(message)) {
        return respond({ success: false, error: message }, 409);
      }
      if (/Selected face not found/i.test(message)) {
        return respond({ success: false, error: "Selected face not found." }, 404);
      }
      return respond({ success: false, error: "Unable to remove the selected face." }, 500);
    }

    if (!data || typeof data !== "object" || Array.isArray(data) || data.success !== true) {
      console.error("Selected-face removal RPC returned an invalid response.");
      return respond({ success: false, error: "Unable to confirm selected-face removal." }, 500);
    }

    return respond({
      success: true,
      message: "Selected face removed. Its group has been returned to photographer review.",
      removedEmbeddingId: data.removed_embedding_id,
      groupId: data.group_id,
    });
  } catch (error) {
    console.error("Selected-face removal API failed:", error);
    return respond({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
