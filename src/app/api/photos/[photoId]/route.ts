
import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import {
  lookupActiveStudioMembership,
  hasStudioRole,
} from "@/lib/auth/studio-membership";

const DELETE_ROLES = ["owner", "admin"] as const;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STORAGE_BUCKETS = [
  "photo-originals",
  "photo-previews",
  "photo-thumbnails",
] as const;

type StorageBucket = (typeof STORAGE_BUCKETS)[number];

function jsonResponse(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function isValidStorageKey(
  key: unknown,
  studioId: string,
  galleryId: string
): key is string {
  if (typeof key !== "string" || key.length > 512) {
    return false;
  }

  const prefix = `${studioId}/${galleryId}/`;

  if (!key.startsWith(prefix)) {
    return false;
  }

  const filename = key.slice(prefix.length);

  return (
    filename.length > 0 &&
    filename.length <= 255 &&
    filename !== "." &&
    filename !== ".." &&
    !filename.includes("/") &&
    !filename.includes("\\") &&
    !filename.includes("..") &&
    !/[\u0000-\u001F\u007F]/.test(filename)
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ photoId: string }> }
) {
  try {
    const { photoId } = await context.params;

    if (!UUID_REGEX.test(photoId)) {
      return jsonResponse(
        { success: false, error: "Invalid photo ID." },
        400
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse(
        { success: false, error: "Authentication required." },
        401
      );
    }

    const {
      data: photo,
      error: photoError,
    } = await supabase
      .from("photos")
      .select(
        "id, studio_id, gallery_id, storage_key, preview_key, thumbnail_key"
      )
      .eq("id", photoId)
      .maybeSingle();

    if (photoError) {
      console.error("Photo retrieval failed:", photoError);

      return jsonResponse(
        { success: false, error: "Could not retrieve photo." },
        500
      );
    }

    if (!photo) {
      return jsonResponse(
        { success: false, error: "Photo not found." },
        404
      );
    }

    const {
      membership,
      error: membershipError,
    } = await lookupActiveStudioMembership(
      supabase,
      user.id,
      photo.studio_id
    );

    if (membershipError) {
      console.error(
        "Photo membership lookup failed:",
        membershipError
      );

      return jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { success: false, error: "Photo not found." },
        404
      );
    }

    if (
      !hasStudioRole(
        membership,
        user.id,
        photo.studio_id,
        DELETE_ROLES
      )
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Only studio owners and admins can delete photos.",
        },
        403
      );
    }

    const storageKeys: {
      bucket: StorageBucket;
      key: string;
    }[] = [];

    const candidates: {
      bucket: StorageBucket;
      key: unknown;
    }[] = [
      {
        bucket: "photo-originals",
        key: photo.storage_key,
      },
      {
        bucket: "photo-previews",
        key: photo.preview_key,
      },
      {
        bucket: "photo-thumbnails",
        key: photo.thumbnail_key,
      },
    ];

    for (const candidate of candidates) {
      if (candidate.key === null || candidate.key === undefined) {
        continue;
      }

      if (
        !isValidStorageKey(
          candidate.key,
          photo.studio_id,
          photo.gallery_id
        )
      ) {
        console.error(
          "Invalid photo storage path; refusing deletion:",
          {
            photoId: photo.id,
            bucket: candidate.bucket,
          }
        );

        return jsonResponse(
          {
            success: false,
            error: "Photo storage information is invalid. Deletion was stopped to protect other files.",
          },
          409
        );
      }

      storageKeys.push({
        bucket: candidate.bucket,
        key: candidate.key,
      });
    }

    const {
      data: deletedPhoto,
      error: deleteError,
    } = await supabase
      .from("photos")
      .delete()
      .eq("id", photo.id)
      .eq("studio_id", photo.studio_id)
      .select("id")
      .maybeSingle();

    if (deleteError) {
      console.error(
        "Photo database deletion failed:",
        deleteError
      );

      return jsonResponse(
        { success: false, error: "Could not delete photo." },
        500
      );
    }

    if (!deletedPhoto) {
      return jsonResponse(
        {
          success: false,
          error: "You do not have permission to delete this photo.",
        },
        403
      );
    }

    let cleanupPending = false;

    if (photo.preview_key) {
      const {
        error: coverError,
      } = await supabase
        .from("galleries")
        .update({
          cover_image_path: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", photo.gallery_id)
        .eq("studio_id", photo.studio_id)
        .eq("cover_image_path", photo.preview_key);

      if (coverError) {
        cleanupPending = true;

        console.error(
          "Gallery cover cleanup failed:",
          coverError
        );
      }
    }

    for (const item of storageKeys) {
      const {
        error: storageError,
      } = await supabase.storage
        .from(item.bucket)
        .remove([item.key]);

      if (storageError) {
        cleanupPending = true;

        console.error(
          `Storage cleanup failed for ${item.bucket}:`,
          {
            photoId: photo.id,
            error: storageError,
          }
        );
      }
    }

    return jsonResponse({
      success: true,
      deletedPhotoId: photo.id,
      cleanupPending,
      message: cleanupPending
        ? "Photo deleted. Some related files or gallery cover references still need cleanup."
        : "Photo and its storage files deleted successfully.",
    });
  } catch (error) {
    console.error("Photo deletion error:", error);

    return jsonResponse(
      { success: false, error: "Unexpected server error." },
      500
    );
  }
}
