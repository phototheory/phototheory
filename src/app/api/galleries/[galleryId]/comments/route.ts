
import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

async function authorizeGallery(galleryId: string) {
  if (!isValidUuid(galleryId)) {
    return {
      error: jsonResponse(
        { success: false, error: "Invalid gallery ID." },
        400
      ),
    };
  }

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: jsonResponse(
        { success: false, error: "Authentication required." },
        401
      ),
    };
  }

  const { data: gallery, error: galleryError } = await supabase
    .from("galleries")
    .select("id, studio_id")
    .eq("id", galleryId)
    .maybeSingle();

  if (galleryError) {
    console.error("Gallery comments lookup failed:", galleryError);
    return {
      error: jsonResponse(
        { success: false, error: "Unable to verify gallery access." },
        500
      ),
    };
  }

  if (!gallery) {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery not found or inaccessible." },
        404
      ),
    };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("studio_members")
    .select("role, status")
    .eq("studio_id", gallery.studio_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    console.error("Gallery comments membership lookup failed:", membershipError);
    return {
      error: jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      ),
    };
  }

  if (!membership) {
    return {
      error: jsonResponse(
        { success: false, error: "Studio access denied." },
        403
      ),
    };
  }

  if (!["owner", "admin"].includes(membership.role)) {
    return {
      error: jsonResponse(
        {
          success: false,
          error: "Only studio owners and admins can moderate comments.",
        },
        403
      ),
    };
  }

  return {
    gallery,
    user,
  };
}

// GET: List comments for this gallery.
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);

    if ("error" in access) return access.error;

    const admin = createAdminClient();

    const { data: comments, error } = await admin
      .from("gallery_share_comments")
      .select(`
        id,
        share_id,
        photo_id,
        visitor_hash,
        display_name,
        comment,
        created_at,
        updated_at
      `)
      .eq("gallery_id", access.gallery.id)
      .eq("studio_id", access.gallery.studio_id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Studio comment listing failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to load gallery comments." },
        500
      );
    }

    const photoIds = [
      ...new Set((comments || []).map((item) => item.photo_id)),
    ];

    const photoMap = new Map<
      string,
      {
        fileName: string;
        thumbnailUrl: string | null;
      }
    >();

    if (photoIds.length > 0) {
      const { data: photos, error: photosError } = await admin
        .from("photos")
        .select("id, file_name, thumbnail_key")
        .eq("gallery_id", access.gallery.id)
        .eq("studio_id", access.gallery.studio_id)
        .in("id", photoIds);

      if (photosError) {
        console.error("Comment photo lookup failed:", photosError);

        return jsonResponse(
          { success: false, error: "Unable to load comment photos." },
          500
        );
      }

      for (const photo of photos || []) {
        let thumbnailUrl: string | null = null;

        if (photo.thumbnail_key) {
          const { data: signed, error: signedError } =
            await admin.storage
              .from("photo-thumbnails")
              .createSignedUrl(photo.thumbnail_key, 60);

          if (!signedError && signed?.signedUrl) {
            thumbnailUrl = signed.signedUrl;
          }
        }

        photoMap.set(photo.id, {
          fileName: photo.file_name,
          thumbnailUrl,
        });
      }
    }

    const safeComments = (comments || []).map((item) => {
      const photo = photoMap.get(item.photo_id);

      return {
        id: item.id,
        photoId: item.photo_id,
        displayName: item.display_name,
        comment: item.comment,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
        photo: photo
          ? {
              fileName: photo.fileName,
              thumbnailUrl: photo.thumbnailUrl,
            }
          : null,
      };
    });

    return jsonResponse({
      success: true,
      total: safeComments.length,
      comments: safeComments,
    });
  } catch (error) {
    console.error("Studio comments listing error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}

// DELETE: Remove a comment from this gallery.
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);

    if ("error" in access) return access.error;

    const commentId = request.nextUrl.searchParams.get("commentId");

    if (!commentId || !isValidUuid(commentId)) {
      return jsonResponse(
        { success: false, error: "A valid comment ID is required." },
        400
      );
    }

    const admin = createAdminClient();

    const { data: deletedComment, error } = await admin
      .from("gallery_share_comments")
      .delete()
      .eq("id", commentId)
      .eq("gallery_id", access.gallery.id)
      .eq("studio_id", access.gallery.studio_id)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("Studio comment deletion failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to delete this comment." },
        500
      );
    }

    if (!deletedComment) {
      return jsonResponse(
        { success: false, error: "Comment not found." },
        404
      );
    }

    return jsonResponse({
      success: true,
      message: "Comment deleted successfully.",
      commentId: deletedComment.id,
    });
  } catch (error) {
    console.error("Studio comment deletion error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}
