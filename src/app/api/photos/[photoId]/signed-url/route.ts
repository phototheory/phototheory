
import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

type RouteContext = {
  params: Promise<{
    photoId: string;
  }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function isValidPreviewKey(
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
  _request: Request,
  context: RouteContext
) {
  try {
    const { photoId } = await context.params;

    if (!UUID_REGEX.test(photoId)) {
      return jsonResponse(
        { error: "Invalid photo ID." },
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
        { error: "Authentication required." },
        401
      );
    }

    const {
      data: photo,
      error: photoError,
    } = await supabase
      .from("photos")
      .select(
        "id, studio_id, gallery_id, preview_key, processing_status"
      )
      .eq("id", photoId)
      .maybeSingle();

    if (photoError) {
      console.error(
        "Photo lookup failed:",
        photoError
      );

      return jsonResponse(
        { error: "Unable to retrieve photo." },
        500
      );
    }

    if (!photo) {
      return jsonResponse(
        { error: "Photo not found or access denied." },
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
        { error: "Unable to verify studio access." },
        500
      );
    }

    if (!membership) {
      return jsonResponse(
        { error: "Photo not found or access denied." },
        404
      );
    }

    if (
      photo.processing_status !== "ready" ||
      !photo.preview_key
    ) {
      return jsonResponse(
        { error: "Photo is not ready for viewing." },
        409
      );
    }

    if (
      !isValidPreviewKey(
        photo.preview_key,
        photo.studio_id,
        photo.gallery_id
      )
    ) {
      console.error(
        "Invalid photo preview storage path:",
        photo.id
      );

      return jsonResponse(
        { error: "Photo preview is unavailable." },
        409
      );
    }

    const {
      data: signedUrl,
      error: signedUrlError,
    } = await supabase.storage
      .from("photo-previews")
      .createSignedUrl(photo.preview_key, 60);

    if (signedUrlError || !signedUrl?.signedUrl) {
      console.error(
        "Photo preview signing failed:",
        photo.id,
        signedUrlError
      );

      return jsonResponse(
        { error: "Unable to generate photo URL." },
        500
      );
    }

    return jsonResponse({
      success: true,
      url: signedUrl.signedUrl,
      expiresIn: 60,
    });
  } catch (error) {
    console.error(
      "Photo signed URL API error:",
      error
    );

    return jsonResponse(
      { error: "Internal server error." },
      500
    );
  }
}
