
import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { hasExactPhotoOrder } from "@/lib/galleries/upload-progress";
import {
  galleryPhotoRange,
  GALLERY_PHOTO_PAGE_SIZE,
  parseGalleryPhotoPage,
} from "@/lib/galleries/photo-pagination";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const MAX_REORDERABLE_PHOTOS = 100;
const PHOTO_WRITE_ROLES = ["owner", "admin", "photographer"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function isValidPhotoStorageKey(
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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;

    const page = parseGalleryPhotoPage(
      request.nextUrl.searchParams.get("page")
    );

    if (page === null) {
      return jsonResponse(
        { success: false, error: "Invalid photo page." },
        400
      );
    }

    if (!UUID_REGEX.test(galleryId)) {
      return jsonResponse(
        { success: false, error: "Invalid gallery ID." },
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
      data: gallery,
      error: galleryError,
    } = await supabase
      .from("galleries")
      .select("id, studio_id, title, status")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error("Gallery lookup failed:", galleryError);

      return jsonResponse(
        { success: false, error: "Unable to retrieve gallery." },
        500
      );
    }

    if (!gallery) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    const {
      membership,
      error: membershipError,
    } = await lookupActiveStudioMembership(
      supabase,
      user.id,
      gallery.studio_id
    );

    if (membershipError) {
      console.error(
        "Studio membership lookup failed:",
        membershipError
      );

      return jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    const { from, through } = galleryPhotoRange(page);

    const {
      data: photos,
      error: photosError,
      count,
    } = await supabase
      .from("photos")
      .select(
        "id, file_name, media_type, processing_status, width, height, file_size_bytes, created_at, sort_order, preview_key, thumbnail_key",
        { count: "exact" }
      )
      .eq("gallery_id", galleryId)
      .eq("studio_id", gallery.studio_id)
      .eq("processing_status", "ready")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, through);

    if (photosError) {
      console.error("Photo listing failed:", photosError);

      return jsonResponse(
        { success: false, error: "Unable to retrieve photos." },
        500
      );
    }

    const rows = photos ?? [];
    const hasMore = rows.length > GALLERY_PHOTO_PAGE_SIZE;
    const pagePhotos = rows.slice(0, GALLERY_PHOTO_PAGE_SIZE);

    const results = await Promise.all(
      pagePhotos.map(async (photo) => {
        let previewUrl: string | null = null;
        let thumbnailUrl: string | null = null;

        let previewAvailable = false;
        let thumbnailAvailable = false;

        if (photo.preview_key) {
          if (
            !isValidPhotoStorageKey(
              photo.preview_key,
              gallery.studio_id,
              gallery.id
            )
          ) {
            console.error(
              "Invalid photo preview storage path:",
              photo.id
            );
          } else {
            const {
              data,
              error,
            } = await supabase.storage
              .from("photo-previews")
              .createSignedUrl(photo.preview_key, 60);

            if (error) {
              console.error(
                "Photo preview signing failed:",
                photo.id,
                error
              );
            } else {
              previewUrl = data?.signedUrl ?? null;
              previewAvailable = !!previewUrl;
            }
          }
        }

        if (photo.thumbnail_key) {
          if (
            !isValidPhotoStorageKey(
              photo.thumbnail_key,
              gallery.studio_id,
              gallery.id
            )
          ) {
            console.error(
              "Invalid photo thumbnail storage path:",
              photo.id
            );
          } else {
            const {
              data,
              error,
            } = await supabase.storage
              .from("photo-thumbnails")
              .createSignedUrl(photo.thumbnail_key, 60);

            if (error) {
              console.error(
                "Photo thumbnail signing failed:",
                photo.id,
                error
              );
            } else {
              thumbnailUrl = data?.signedUrl ?? null;
              thumbnailAvailable = !!thumbnailUrl;
            }
          }
        }

        return {
          id: photo.id,
          fileName: photo.file_name,
          mediaType: photo.media_type,
          width: photo.width,
          height: photo.height,
          fileSizeBytes: photo.file_size_bytes,
          createdAt: photo.created_at,
          previewUrl,
          thumbnailUrl,
          previewAvailable,
          thumbnailAvailable,
        };
      })
    );

    return jsonResponse({
      success: true,
      gallery: {
        id: gallery.id,
        title: gallery.title,
        status: gallery.status,
      },
      total: count ?? from + results.length,
      page,
      hasMore,
      photos: results,
    });
  } catch (error) {
    console.error("Gallery photos API error:", error);

    return jsonResponse(
      { success: false, error: "Internal server error." },
      500
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;

    if (!UUID_REGEX.test(galleryId)) {
      return jsonResponse(
        { success: false, error: "Invalid gallery ID." },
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
      data: gallery,
      error: galleryError,
    } = await supabase
      .from("galleries")
      .select("id, studio_id, status")
      .eq("id", galleryId)
      .maybeSingle();

    if (galleryError) {
      console.error(
        "Gallery photo order gallery lookup failed:",
        galleryError
      );

      return jsonResponse(
        { success: false, error: "Unable to verify gallery access." },
        500
      );
    }

    if (!gallery) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    const {
      data: membership,
      error: membershipError,
    } = await supabase
      .from("studio_members")
      .select("role, status")
      .eq("studio_id", gallery.studio_id)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      console.error(
        "Gallery photo order membership lookup failed:",
        membershipError
      );

      return jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      );
    }

    if (gallery.status === "archived") {
      return jsonResponse(
        { success: false, error: "Archived galleries cannot be modified." },
        409
      );
    }

    if (!PHOTO_WRITE_ROLES.includes(membership.role)) {
      return jsonResponse(
        {
          success: false,
          error: "You cannot reorder photos in this gallery.",
        },
        403
      );
    }

    const body = await parsePublicJsonBody(request);

    if (!body) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid or oversized JSON request body.",
        },
        400
      );
    }

    if (
      Object.keys(body).length !== 1 ||
      !Array.isArray(body.photoIds)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "A valid ordered photo ID list is required.",
        },
        400
      );
    }

    if (body.photoIds.length > MAX_REORDERABLE_PHOTOS) {
      return jsonResponse(
        {
          success: false,
          error: "Photo reordering currently supports up to 100 ready photos per gallery.",
        },
        409
      );
    }

    if (
      !body.photoIds.every(
        (photoId) =>
          typeof photoId === "string" &&
          UUID_REGEX.test(photoId)
      )
    ) {
      return jsonResponse(
        {
          success: false,
          error: "A valid ordered photo ID list is required.",
        },
        400
      );
    }

    const {
      data: photos,
      error: photosError,
    } = await supabase
      .from("photos")
      .select("id")
      .eq("gallery_id", galleryId)
      .eq("studio_id", gallery.studio_id)
      .eq("processing_status", "ready")
      .limit(MAX_REORDERABLE_PHOTOS + 1);

    if (photosError) {
      console.error(
        "Gallery photo order lookup failed:",
        photosError
      );

      return jsonResponse(
        { success: false, error: "Unable to verify gallery photos." },
        500
      );
    }

    const existingIds = (photos ?? []).map(
      (photo) => photo.id
    );

    if (existingIds.length > MAX_REORDERABLE_PHOTOS) {
      return jsonResponse(
        {
          success: false,
          error: "Photo reordering currently supports up to 100 ready photos per gallery.",
        },
        409
      );
    }

    if (!hasExactPhotoOrder(existingIds, body.photoIds)) {
      return jsonResponse(
        {
          success: false,
          error: "The photo list changed. Refresh the gallery and try again.",
        },
        409
      );
    }

    for (const [sortOrder, photoId] of body.photoIds.entries()) {
      const {
        data: updatedPhoto,
        error: updateError,
      } = await supabase
        .from("photos")
        .update({ sort_order: sortOrder })
        .eq("id", photoId)
        .eq("gallery_id", galleryId)
        .eq("studio_id", gallery.studio_id)
        .select("id")
        .maybeSingle();

      if (updateError || !updatedPhoto) {
        console.error(
          "Gallery photo order update failed:",
          updateError
        );

        return jsonResponse(
          {
            success: false,
            error: "Unable to save the full photo order. Refresh the gallery before trying again.",
          },
          500
        );
      }
    }

    return jsonResponse({
      success: true,
      updated: body.photoIds.length,
    });
  } catch (error) {
    console.error("Gallery photo order API error:", error);

    return jsonResponse(
      { success: false, error: "Unable to save gallery photo order." },
      500
    );
  }
}
