
import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "crypto";

import { NextRequest, NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getVisitorHash } from "@/lib/public-gallery/visitor";
import { recordGalleryActivity } from "@/lib/public-gallery/activity";
import { consumePublicRateLimit } from "@/lib/public-gallery/rate-limit";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

type RouteContext = {
  params: Promise<{ token: string }>;
};

const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(
  data: Record<string, unknown>,
  status = 200,
  extraHeaders?: Record<string, string>
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      ...extraHeaders,
    },
  });
}

async function checkRateLimit(
  request: NextRequest,
  token: string,
  scope: string,
  limit: number,
  windowSeconds: number
) {
  const result = await consumePublicRateLimit({
    scope,
    token,
    request,
    limit,
    windowSeconds,
  });

  if (result.allowed) {
    return null;
  }

  const resetTimestamp = new Date(result.resetAt).getTime();

  const retryAfter = Number.isFinite(resetTimestamp)
    ? Math.max(
        1,
        Math.ceil((resetTimestamp - Date.now()) / 1000)
      )
    : windowSeconds;

  return jsonResponse(
    {
      success: false,
      error: "Too many requests. Please try again later.",
      retryAfter,
    },
    429,
    {
      "Retry-After": String(retryAfter),
    }
  );
}

function validToken(token: string) {
  return TOKEN_REGEX.test(token);
}

function validUuid(value: string) {
  return UUID_REGEX.test(value);
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function getSessionSecret() {
  const secret = process.env.SHARE_SESSION_SECRET;

  if (!secret || secret.length < 64) {
    throw new Error("SHARE_SESSION_SECRET is missing or invalid.");
  }

  return secret;
}

function safeCompare(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}

function getExpiryStatus(
  expiresAt: string | null
): "valid" | "expired" | "invalid" {
  if (!expiresAt) {
    return "valid";
  }

  const timestamp = new Date(expiresAt).getTime();

  if (!Number.isFinite(timestamp)) {
    return "invalid";
  }

  return timestamp <= Date.now() ? "expired" : "valid";
}

function hasValidPasswordSession(
  request: NextRequest,
  tokenHash: string
) {
  const cookieName = `pt_share_${tokenHash.slice(0, 12)}`;
  const cookieValue = request.cookies.get(cookieName)?.value;

  if (!cookieValue) {
    return false;
  }

  const parts = cookieValue.split(".");

  if (parts.length !== 2) {
    return false;
  }

  const [expiresValue, signature] = parts;

  if (
    !expiresValue ||
    !signature ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }

  const expiresAt = Number(expiresValue);

  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Math.floor(Date.now() / 1000)
  ) {
    return false;
  }

  const expected = createHmac("sha256", getSessionSecret())
    .update(`${tokenHash}.${expiresAt}`)
    .digest("hex");

  return safeCompare(
    Buffer.from(signature, "hex"),
    Buffer.from(expected, "hex")
  );
}

async function authorizeRequest(
  request: NextRequest,
  token: string
) {
  if (!validToken(token)) {
    return {
      error: jsonResponse(
        { success: false, error: "Invalid gallery link." },
        400
      ),
    };
  }

  const admin = createAdminClient();
  const tokenHash = hashToken(token);

  const { data: share, error } = await admin
    .from("gallery_shares")
    .select(`
      id,
      studio_id,
      gallery_id,
      password_hash,
      allow_favorites,
      expires_at,
      status
    `)
    .eq("share_token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    console.error("Favorite share lookup failed:", error);

    return {
      error: jsonResponse(
        { success: false, error: "Unable to validate gallery." },
        500
      ),
    };
  }

  if (!share) {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery link not found." },
        404
      ),
    };
  }

  if (share.status !== "active") {
    return {
      error: jsonResponse(
        {
          success: false,
          error: "This gallery link is no longer active.",
        },
        410
      ),
    };
  }

  const { data: activeGallery, error: galleryStatusError } = await admin
    .from("galleries")
    .select("id, status")
    .eq("id", share.gallery_id)
    .eq("studio_id", share.studio_id)
    .maybeSingle();

  if (galleryStatusError) {
    console.error("Public gallery status lookup failed:", galleryStatusError);
    return {
      error: jsonResponse(
        { success: false, error: "Unable to validate gallery access." },
        500
      ),
    };
  }

  if (!activeGallery || activeGallery.status === "archived") {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery is unavailable." },
        404
      ),
    };
  }

  const expiryStatus = getExpiryStatus(share.expires_at);

  if (expiryStatus === "invalid") {
    console.error("Invalid favorite share expiry:", share.id);

    return {
      error: jsonResponse(
        {
          success: false,
          error: "Unable to validate gallery access.",
        },
        500
      ),
    };
  }

  if (expiryStatus === "expired") {
    return {
      error: jsonResponse(
        { success: false, error: "This gallery link has expired." },
        410
      ),
    };
  }

  if (!share.allow_favorites) {
    return {
      error: jsonResponse(
        {
          success: false,
          error: "Favorites are disabled for this gallery.",
        },
        403
      ),
    };
  }

  if (
    share.password_hash &&
    !hasValidPasswordSession(request, tokenHash)
  ) {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery password required." },
        423
      ),
    };
  }

  const visitorHash = getVisitorHash(request, token);

  if (!visitorHash) {
    return {
      error: jsonResponse(
        {
          success: false,
          error: "Visitor session unavailable. Please reload the gallery.",
        },
        401
      ),
    };
  }

  return {
    admin,
    share,
    visitorHash,
  };
}

function hasOnlyPhotoId(body: Record<string, unknown>) {
  return (
    Object.keys(body).length === 1 &&
    Object.keys(body)[0] === "photoId" &&
    typeof body.photoId === "string" &&
    validUuid(body.photoId)
  );
}

// GET: Retrieve favorites belonging to the current visitor.
export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token } = await context.params;

    if (!validToken(token)) {
      return jsonResponse(
        { success: false, error: "Invalid gallery link." },
        400
      );
    }

    const rateLimitResponse = await checkRateLimit(
      request,
      token,
      "favorites-get",
      60,
      60
    );

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const auth = await authorizeRequest(request, token);

    if ("error" in auth) {
      return auth.error;
    }

    const { admin, share, visitorHash } = auth;

    const { data, error } = await admin
      .from("gallery_share_favorites")
      .select("photo_id")
      .eq("share_id", share.id)
      .eq("studio_id", share.studio_id)
      .eq("gallery_id", share.gallery_id)
      .eq("visitor_hash", visitorHash);

    if (error) {
      console.error("Favorite lookup failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to load favorites." },
        500
      );
    }

    return jsonResponse({
      success: true,
      favorites: (data ?? []).map((item) => item.photo_id),
    });
  } catch (error) {
    console.error("Public favorites GET error:", error);

    return jsonResponse(
      { success: false, error: "Unable to load favorites." },
      500
    );
  }
}

// POST: Add a favorite.
export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token } = await context.params;

    if (!validToken(token)) {
      return jsonResponse(
        { success: false, error: "Invalid gallery link." },
        400
      );
    }

    const rateLimitResponse = await checkRateLimit(
      request,
      token,
      "favorites-post",
      20,
      60
    );

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const auth = await authorizeRequest(request, token);

    if ("error" in auth) {
      return auth.error;
    }

    const { admin, share, visitorHash } = auth;

    const body = await parsePublicJsonBody(request);

    if (!body || !hasOnlyPhotoId(body)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid photo details or request body.",
        },
        400
      );
    }

    const photoId = body.photoId as string;

    const { data: photo, error: photoError } = await admin
      .from("photos")
      .select("id")
      .eq("id", photoId)
      .eq("gallery_id", share.gallery_id)
      .eq("studio_id", share.studio_id)
      .eq("processing_status", "ready")
      .maybeSingle();

    if (photoError) {
      console.error("Favorite photo lookup failed:", photoError);

      return jsonResponse(
        { success: false, error: "Unable to validate photo." },
        500
      );
    }

    if (!photo) {
      return jsonResponse(
        { success: false, error: "Photo not found in this gallery." },
        404
      );
    }

    const { error } = await admin
      .from("gallery_share_favorites")
      .insert({
        share_id: share.id,
        studio_id: share.studio_id,
        gallery_id: share.gallery_id,
        photo_id: photoId,
        visitor_hash: visitorHash,
      });

    // A duplicate favorite is treated as an idempotent success.
    if (error && error.code !== "23505") {
      console.error("Favorite creation failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to save favorite." },
        500
      );
    }

    // Record activity only when a new favorite was inserted.
    if (!error) {
      await recordGalleryActivity({
        studioId: share.studio_id,
        galleryId: share.gallery_id,
        shareId: share.id,
        photoId,
        activityType: "favorite_added",
        visitorId: visitorHash,
        metadata: {
          source: "public_gallery",
        },
      });
    }

    return jsonResponse({
      success: true,
      photoId,
      favorited: true,
    });
  } catch (error) {
    console.error("Public favorites POST error:", error);

    return jsonResponse(
      { success: false, error: "Unable to save favorite." },
      500
    );
  }
}

// DELETE: Remove a favorite belonging to the current visitor.
export async function DELETE(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token } = await context.params;

    if (!validToken(token)) {
      return jsonResponse(
        { success: false, error: "Invalid gallery link." },
        400
      );
    }

    const rateLimitResponse = await checkRateLimit(
      request,
      token,
      "favorites-delete",
      20,
      60
    );

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const auth = await authorizeRequest(request, token);

    if ("error" in auth) {
      return auth.error;
    }

    const { admin, share, visitorHash } = auth;

    const body = await parsePublicJsonBody(request);

    if (!body || !hasOnlyPhotoId(body)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid photo details or request body.",
        },
        400
      );
    }

    const photoId = body.photoId as string;

    const { data: deletedFavorites, error } = await admin
      .from("gallery_share_favorites")
      .delete()
      .eq("share_id", share.id)
      .eq("studio_id", share.studio_id)
      .eq("gallery_id", share.gallery_id)
      .eq("photo_id", photoId)
      .eq("visitor_hash", visitorHash)
      .select("photo_id");

    if (error) {
      console.error("Favorite removal failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to remove favorite." },
        500
      );
    }

    if (deletedFavorites && deletedFavorites.length > 0) {
      await recordGalleryActivity({
        studioId: share.studio_id,
        galleryId: share.gallery_id,
        shareId: share.id,
        photoId,
        activityType: "favorite_removed",
        visitorId: visitorHash,
        metadata: {
          source: "public_gallery",
        },
      });
    }

    return jsonResponse({
      success: true,
      photoId,
      favorited: false,
    });
  } catch (error) {
    console.error("Public favorites DELETE error:", error);

    return jsonResponse(
      { success: false, error: "Unable to remove favorite." },
      500
    );
  }
}
