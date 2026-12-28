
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

type ActivityType = "gallery_view" | "photo_view";

const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function safeCompare(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}

function hasValidSession(
  request: NextRequest,
  tokenHash: string
): boolean {
  const secret = process.env.SHARE_SESSION_SECRET;

  if (!secret || secret.length < 64) {
    throw new Error("SHARE_SESSION_SECRET is missing or invalid.");
  }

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

  const expectedSignature = createHmac("sha256", secret)
    .update(`${tokenHash}.${expiresAt}`)
    .digest("hex");

  return safeCompare(
    Buffer.from(signature, "hex"),
    Buffer.from(expectedSignature, "hex")
  );
}

async function checkRateLimit(
  request: NextRequest,
  token: string
) {
  const result = await consumePublicRateLimit({
    scope: "public_gallery_activity",
    token,
    request,
    limit: 120,
    windowSeconds: 60,
  });

  if (!result.allowed) {
    const retryAfter = Math.max(
      1,
      Math.ceil(
        (new Date(result.resetAt).getTime() - Date.now()) / 1000
      )
    );

    return jsonResponse(
      {
        success: false,
        error: "Too many activity requests. Please try again later.",
        retryAfter,
      },
      429,
      {
        "Retry-After": String(retryAfter),
      }
    );
  }

  return null;
}

function validateActivityBody(
  body: Record<string, unknown>
): {
  activityType: ActivityType;
  photoId: string | null;
} | null {
  const allowedKeys = ["activityType", "photoId"];

  if (Object.keys(body).some((key) => !allowedKeys.includes(key))) {
    return null;
  }

  if (
    body.activityType !== "gallery_view" &&
    body.activityType !== "photo_view"
  ) {
    return null;
  }

  if (body.activityType === "gallery_view") {
    if (body.photoId !== undefined) {
      return null;
    }

    return {
      activityType: "gallery_view",
      photoId: null,
    };
  }

  if (
    typeof body.photoId !== "string" ||
    !UUID_REGEX.test(body.photoId)
  ) {
    return null;
  }

  return {
    activityType: "photo_view",
    photoId: body.photoId,
  };
}

export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token } = await context.params;

    // Validate the public share token before processing the request.
    if (!TOKEN_REGEX.test(token)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid gallery link.",
        },
        400
      );
    }

    // Protect the endpoint from excessive requests.
    const rateLimitResponse = await checkRateLimit(request, token);

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    // Parse JSON using the existing 8 KB request-body limit.
    const body = await parsePublicJsonBody(request);

    if (!body) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid request body.",
        },
        400
      );
    }

    // Accept only supported activity types and their required fields.
    const validatedBody = validateActivityBody(body);

    if (!validatedBody) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid activity request.",
        },
        400
      );
    }

    const { activityType, photoId } = validatedBody;

    const tokenHash = hashToken(token);

    const admin = createAdminClient();

    // Find the share using the hashed token.
    const { data: share, error: shareError } = await admin
      .from("gallery_shares")
      .select(`
        id,
        studio_id,
        gallery_id,
        password_hash,
        expires_at,
        status
      `)
      .eq("share_token_hash", tokenHash)
      .maybeSingle();

    if (shareError) {
      console.error("Activity share lookup failed:", shareError);

      return jsonResponse(
        {
          success: false,
          error: "Unable to validate gallery access.",
        },
        500
      );
    }

    if (!share) {
      return jsonResponse(
        {
          success: false,
          error: "Gallery link not found.",
        },
        404
      );
    }

    // Revoked or otherwise inactive shares cannot record activity.
    if (share.status !== "active") {
      return jsonResponse(
        {
          success: false,
          error: "Gallery link is no longer active.",
        },
        410
      );
    }

    const { data: activeGallery, error: galleryStatusError } = await admin
      .from("galleries")
      .select("id, status")
      .eq("id", share.gallery_id)
      .eq("studio_id", share.studio_id)
      .maybeSingle();

    if (galleryStatusError) {
      console.error("Public gallery status lookup failed:", galleryStatusError);
      return jsonResponse(
        { success: false, error: "Unable to validate gallery access." },
        500
      );
    }

    if (!activeGallery || activeGallery.status === "archived") {
      return jsonResponse(
        { success: false, error: "Gallery is unavailable." },
        404
      );
    }

    // Check the share expiry.
    if (share.expires_at) {
      const expiryTime = new Date(share.expires_at).getTime();

      if (!Number.isFinite(expiryTime)) {
        console.error("Invalid gallery share expiry:", share.id);

        return jsonResponse(
          {
            success: false,
            error: "Unable to validate gallery access.",
          },
          500
        );
      }

      if (expiryTime <= Date.now()) {
        return jsonResponse(
          {
            success: false,
            error: "Gallery link has expired.",
          },
          410
        );
      }
    }

    // Password-protected shares require a valid signed session cookie.
    if (
      share.password_hash &&
      !hasValidSession(request, tokenHash)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Please unlock this gallery.",
        },
        401
      );
    }

    // Resolve the visitor identity from the visitor cookie.
    const visitorHash = getVisitorHash(request, token);

    if (!visitorHash) {
      return jsonResponse(
        {
          success: false,
          error: "Visitor session is missing. Reload the gallery.",
        },
        401
      );
    }

    // A photo-view event must reference a ready photo
    // belonging to this exact gallery and studio.
    if (activityType === "photo_view") {
      if (!photoId) {
        return jsonResponse(
          {
            success: false,
            error: "Invalid photo ID.",
          },
          400
        );
      }

      const { data: photo, error: photoError } = await admin
        .from("photos")
        .select("id")
        .eq("id", photoId)
        .eq("gallery_id", share.gallery_id)
        .eq("studio_id", share.studio_id)
        .eq("processing_status", "ready")
        .maybeSingle();

      if (photoError) {
        console.error("Activity photo lookup failed:", photoError);

        return jsonResponse(
          {
            success: false,
            error: "Unable to validate photo.",
          },
          500
        );
      }

      if (!photo) {
        return jsonResponse(
          {
            success: false,
            error: "Photo not found.",
          },
          404
        );
      }
    }

    // Record only the supported activity fields.
    // Never accept visitor identity, studio ID, gallery ID,
    // share ID, or metadata supplied by the public client.
    const recorded = await recordGalleryActivity({
      studioId: share.studio_id,
      galleryId: share.gallery_id,
      shareId: share.id,
      photoId,
      activityType,
      visitorId: visitorHash,
      metadata: {
        source: "public_gallery",
      },
    });

    if (!recorded) {
      return jsonResponse(
        {
          success: false,
          error: "Unable to record activity.",
        },
        500
      );
    }

    return jsonResponse({
      success: true,
    });
  } catch (error) {
    console.error("Public activity API error:", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to record activity.",
      },
      500
    );
  }
}
