
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_ROLES = [
  "owner",
  "admin",
  "photographer",
];

const COVER_URL_EXPIRY_SECONDS = 60 * 60;

type Gallery = {
  id: string;
  studio_id: string;
  cover_image_path: string | null;
};

function jsonResponse(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function isValidCoverStorageKey(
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

async function authorizeGallery(
  galleryId: string,
  requireWrite = false
) {
  if (!UUID_REGEX.test(galleryId)) {
    return {
      error: jsonResponse(
        { success: false, error: "Invalid gallery ID." },
        400
      ),
      supabase: null,
      gallery: null,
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
      supabase: null,
      gallery: null,
    };
  }

  const { data: gallery, error: galleryError } =
    await supabase
      .from("galleries")
      .select("id, studio_id, cover_image_path")
      .eq("id", galleryId)
      .maybeSingle();

  if (galleryError) {
    console.error("Cover gallery lookup error:", galleryError);

    return {
      error: jsonResponse(
        { success: false, error: "Could not retrieve gallery." },
        500
      ),
      supabase: null,
      gallery: null,
    };
  }

  if (!gallery) {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery not found." },
        404
      ),
      supabase: null,
      gallery: null,
    };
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
      "Cover membership lookup error:",
      membershipError
    );

    return {
      error: jsonResponse(
        { success: false, error: "Could not verify studio access." },
        500
      ),
      supabase: null,
      gallery: null,
    };
  }

  if (!membership) {
    return {
      error: jsonResponse(
        { success: false, error: "Studio access denied." },
        403
      ),
      supabase: null,
      gallery: null,
    };
  }

  if (
    requireWrite &&
    !ALLOWED_ROLES.includes(membership.role)
  ) {
    return {
      error: jsonResponse(
        {
          success: false,
          error:
            "You do not have permission to manage this gallery cover.",
        },
        403
      ),
      supabase: null,
      gallery: null,
    };
  }

  return {
    error: null,
    supabase,
    gallery: gallery as Gallery,
  };
}

// GET /api/galleries/[galleryId]/cover
export async function GET(
  _request: Request,
  context: {
    params: Promise<{ galleryId: string }>;
  }
) {
  try {
    const { galleryId } = await context.params;
    const auth = await authorizeGallery(galleryId);

    if (auth.error) return auth.error;

    const { supabase, gallery } = auth;

    if (!supabase || !gallery) {
      return jsonResponse(
        { success: false, error: "Unable to access gallery." },
        500
      );
    }

    if (!gallery.cover_image_path) {
      return jsonResponse({
        success: true,
        cover_image_path: null,
        cover_image_url: null,
        photoId: null,
      });
    }

    if (
      !isValidCoverStorageKey(
        gallery.cover_image_path,
        gallery.studio_id,
        gallery.id
      )
    ) {
      console.error(
        "Invalid gallery cover storage path:",
        gallery.id
      );

      return jsonResponse(
        {
          success: false,
          error: "Gallery cover storage path is invalid.",
        },
        500
      );
    }

    const {
      data: photo,
      error: photoError,
    } = await supabase
      .from("photos")
      .select("id")
      .eq("gallery_id", gallery.id)
      .eq("studio_id", gallery.studio_id)
      .eq("preview_key", gallery.cover_image_path)
      .eq("processing_status", "ready")
      .maybeSingle();

    if (photoError) {
      console.error("Cover photo lookup error:", photoError);

      return jsonResponse(
        {
          success: false,
          error: "Could not retrieve gallery cover.",
        },
        500
      );
    }

    if (!photo) {
      return jsonResponse({
        success: true,
        cover_image_path: null,
        cover_image_url: null,
        photoId: null,
      });
    }

    const {
      data: signedUrlData,
      error: signedUrlError,
    } = await supabase.storage
      .from("photo-previews")
      .createSignedUrl(
        gallery.cover_image_path,
        COVER_URL_EXPIRY_SECONDS
      );

    if (signedUrlError || !signedUrlData?.signedUrl) {
      console.error(
        "Cover preview signing error:",
        signedUrlError
      );

      return jsonResponse(
        {
          success: false,
          error: "Could not load gallery cover preview.",
        },
        500
      );
    }

    return jsonResponse({
      success: true,
      cover_image_path: gallery.cover_image_path,
      cover_image_url: signedUrlData.signedUrl,
      photoId: photo.id,
    });
  } catch (error) {
    console.error("Gallery cover retrieval error:", error);

    return jsonResponse(
      { success: false, error: "Unexpected server error." },
      500
    );
  }
}

// PUT /api/galleries/[galleryId]/cover
// Body: { "photoId": "UUID" }
export async function PUT(
  request: NextRequest,
  context: {
    params: Promise<{ galleryId: string }>;
  }
) {
  try {
    const { galleryId } = await context.params;

    const auth = await authorizeGallery(
      galleryId,
      true
    );

    if (auth.error) return auth.error;

    const { supabase, gallery } = auth;

    if (!supabase || !gallery) {
      return jsonResponse(
        { success: false, error: "Unable to access gallery." },
        500
      );
    }

    const body = await parsePublicJsonBody(request);

    if (!body) {
      return jsonResponse(
        { success: false, error: "Invalid or oversized JSON request body." },
        400
      );
    }

    if (
      Object.keys(body).length !== 1 ||
      typeof body.photoId !== "string"
    ) {
      return jsonResponse(
        { success: false, error: "A valid photoId is required." },
        400
      );
    }

    const photoId = body.photoId.trim();

    if (!UUID_REGEX.test(photoId)) {
      return jsonResponse(
        { success: false, error: "A valid photoId is required." },
        400
      );
    }

    const {
      data: photo,
      error: photoError,
    } = await supabase
      .from("photos")
      .select(
        "id, gallery_id, studio_id, preview_key, processing_status"
      )
      .eq("id", photoId)
      .eq("gallery_id", gallery.id)
      .eq("studio_id", gallery.studio_id)
      .maybeSingle();

    if (photoError) {
      console.error("Cover photo lookup error:", photoError);

      return jsonResponse(
        {
          success: false,
          error: "Could not retrieve the selected photo.",
        },
        500
      );
    }

    if (!photo) {
      return jsonResponse(
        {
          success: false,
          error:
            "The selected photo does not belong to this gallery.",
        },
        404
      );
    }

    if (photo.processing_status !== "ready") {
      return jsonResponse(
        {
          success: false,
          error: "The selected photo is not ready yet.",
        },
        400
      );
    }

    if (
      !isValidCoverStorageKey(
        photo.preview_key,
        gallery.studio_id,
        gallery.id
      )
    ) {
      console.error(
        "Invalid selected cover preview path:",
        photo.id
      );

      return jsonResponse(
        {
          success: false,
          error: "The selected photo preview path is invalid.",
        },
        400
      );
    }

    const {
      data: updatedGallery,
      error: updateError,
    } = await supabase
      .from("galleries")
      .update({
        cover_image_path: photo.preview_key,
        updated_at: new Date().toISOString(),
      })
      .eq("id", gallery.id)
      .eq("studio_id", gallery.studio_id)
      .select("id, cover_image_path")
      .single();

    if (updateError || !updatedGallery) {
      console.error(
        "Gallery cover update error:",
        updateError
      );

      return jsonResponse(
        { success: false, error: "Could not update gallery cover." },
        500
      );
    }

    const {
      data: signedUrlData,
      error: signedUrlError,
    } = await supabase.storage
      .from("photo-previews")
      .createSignedUrl(
        photo.preview_key,
        COVER_URL_EXPIRY_SECONDS
      );

    if (signedUrlError || !signedUrlData?.signedUrl) {
      console.error(
        "Cover preview signing error:",
        signedUrlError
      );

      return jsonResponse({
        success: true,
        message:
          "Gallery cover updated. Preview URL could not be generated.",
        photoId: photo.id,
        cover_image_path: updatedGallery.cover_image_path,
        cover_image_url: null,
      });
    }

    return jsonResponse({
      success: true,
      message: "Gallery cover updated successfully.",
      photoId: photo.id,
      cover_image_path: updatedGallery.cover_image_path,
      cover_image_url: signedUrlData.signedUrl,
    });
  } catch (error) {
    console.error("Gallery cover update error:", error);

    return jsonResponse(
      { success: false, error: "Unexpected server error." },
      500
    );
  }
}

// DELETE /api/galleries/[galleryId]/cover
export async function DELETE(
  _request: Request,
  context: {
    params: Promise<{ galleryId: string }>;
  }
) {
  try {
    const { galleryId } = await context.params;

    const auth = await authorizeGallery(
      galleryId,
      true
    );

    if (auth.error) return auth.error;

    const { supabase, gallery } = auth;

    if (!supabase || !gallery) {
      return jsonResponse(
        { success: false, error: "Unable to access gallery." },
        500
      );
    }

    const { error } = await supabase
      .from("galleries")
      .update({
        cover_image_path: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", gallery.id)
      .eq("studio_id", gallery.studio_id);

    if (error) {
      console.error("Gallery cover removal error:", error);

      return jsonResponse(
        { success: false, error: "Could not remove gallery cover." },
        500
      );
    }

    return jsonResponse({
      success: true,
      message: "Gallery cover removed successfully.",
    });
  } catch (error) {
    console.error("Gallery cover removal error:", error);

    return jsonResponse(
      { success: false, error: "Unexpected server error." },
      500
    );
  }
}
