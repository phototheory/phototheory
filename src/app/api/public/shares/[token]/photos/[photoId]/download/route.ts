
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

type RouteContext = {
  params: Promise<{
    token: string;
    photoId: string;
  }>;
};

const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function errorResponse(
  message: string,
  status: number,
  extraHeaders?: Record<string, string>
) {
  return NextResponse.json(
    {
      success: false,
      error: message,
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        ...extraHeaders,
      },
    }
  );
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function safeCompare(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}

function getSessionSecret() {
  const secret = process.env.SHARE_SESSION_SECRET;

  if (!secret || secret.length < 64) {
    throw new Error("SHARE_SESSION_SECRET is missing or invalid.");
  }

  return secret;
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

function hasValidSession(
  request: NextRequest,
  tokenHash: string
): boolean {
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

  const expected = createHmac(
    "sha256",
    getSessionSecret()
  )
    .update(`${tokenHash}.${expiresAt}`)
    .digest("hex");

  return safeCompare(
    Buffer.from(signature, "hex"),
    Buffer.from(expected, "hex")
  );
}

async function checkRateLimit(
  request: NextRequest,
  token: string
) {
  const result = await consumePublicRateLimit({
    scope: "public_photo_download",
    token,
    request,
    limit: 20,
    windowSeconds: 60,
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
    : 60;

  return errorResponse(
    "Too many download requests. Please try again later.",
    429,
    {
      "Retry-After": String(retryAfter),
    }
  );
}

function isValidStorageKey(
  storageKey: string,
  studioId: string,
  galleryId: string
) {
  const expectedPrefix = `${studioId}/${galleryId}/`;

  if (!storageKey.startsWith(expectedPrefix)) {
    return false;
  }

  const remainingPath = storageKey.slice(expectedPrefix.length);

  if (
    !remainingPath ||
    remainingPath.includes("/") ||
    remainingPath.includes("\\") ||
    remainingPath === "." ||
    remainingPath === ".." ||
    remainingPath.includes("..") ||
    /[\u0000-\u001F\u007F]/.test(remainingPath)
  ) {
    return false;
  }

  return true;
}

function isValidDownloadFileName(fileName: string | null) {
  if (
    !fileName ||
    fileName.length > 255 ||
    fileName.trim().length === 0 ||
    /[\u0000-\u001F\u007F]/.test(fileName) ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    fileName === "." ||
    fileName === ".."
  ) {
    return false;
  }

  return true;
}

function isValidSignedUrl(
  signedUrl: string,
  supabaseUrl: string
) {
  try {
    const signed = new URL(signedUrl);
    const expected = new URL(supabaseUrl);

    return (
      signed.protocol === "https:" &&
      signed.origin === expected.origin &&
      signed.username === "" &&
      signed.password === "" &&
      signed.pathname.startsWith("/storage/v1/object/sign/")
    );
  } catch {
    return false;
  }
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token, photoId } = await context.params;

    if (!TOKEN_REGEX.test(token)) {
      return errorResponse("Invalid gallery link.", 400);
    }

    if (!UUID_REGEX.test(photoId)) {
      return errorResponse("Invalid photo ID.", 400);
    }

    const rateLimitResponse = await checkRateLimit(
      request,
      token
    );

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const tokenHash = hashToken(token);
    const admin = createAdminClient();

    const { data: share, error: shareError } = await admin
      .from("gallery_shares")
      .select(`
        id,
        studio_id,
        gallery_id,
        password_hash,
        allow_download,
        expires_at,
        status
      `)
      .eq("share_token_hash", tokenHash)
      .maybeSingle();

    if (shareError) {
      console.error("Download share lookup failed:", shareError);

      return errorResponse(
        "Unable to validate gallery access.",
        500
      );
    }

    if (!share) {
      return errorResponse(
        "Gallery link not found.",
        404
      );
    }

    if (share.status !== "active") {
      return errorResponse(
        "This gallery link is no longer active.",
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
      console.error("Public download gallery status lookup failed:", galleryStatusError);
      return errorResponse("Unable to validate gallery access.", 500);
    }

    if (!activeGallery || activeGallery.status === "archived") {
      return errorResponse("Gallery is unavailable.", 404);
    }

    const expiryStatus = getExpiryStatus(share.expires_at);

    if (expiryStatus === "invalid") {
      console.error("Invalid share expiry:", share.id);

      return errorResponse(
        "Unable to validate gallery access.",
        500
      );
    }

    if (expiryStatus === "expired") {
      return errorResponse(
        "This gallery link has expired.",
        410
      );
    }

    if (!share.allow_download) {
      return errorResponse(
        "Downloads are disabled for this gallery.",
        403
      );
    }

    if (
      share.password_hash &&
      !hasValidSession(request, tokenHash)
    ) {
      return errorResponse(
        "Please unlock this gallery before downloading.",
        401
      );
    }

    const { data: photo, error: photoError } = await admin
      .from("photos")
      .select(`
        id,
        studio_id,
        gallery_id,
        file_name,
        storage_key,
        processing_status
      `)
      .eq("id", photoId)
      .eq("gallery_id", share.gallery_id)
      .eq("studio_id", share.studio_id)
      .eq("processing_status", "ready")
      .maybeSingle();

    if (photoError) {
      console.error("Download photo lookup failed:", photoError);

      return errorResponse(
        "Unable to retrieve this photo.",
        500
      );
    }

    if (!photo || !photo.storage_key) {
      return errorResponse("Photo not found.", 404);
    }

    if (
      !isValidStorageKey(
        photo.storage_key,
        share.studio_id,
        share.gallery_id
      )
    ) {
      console.error(
        "Download storage path validation failed:",
        {
          photoId: photo.id,
          studioId: share.studio_id,
          galleryId: share.gallery_id,
        }
      );

      return errorResponse(
        "Unable to validate this photograph.",
        500
      );
    }

    if (!isValidDownloadFileName(photo.file_name)) {
      console.error(
        "Invalid download filename:",
        photo.id
      );

      return errorResponse(
        "Unable to validate download filename.",
        500
      );
    }

    const visitorHash = getVisitorHash(request, token);

    if (!visitorHash) {
      return errorResponse(
        "Visitor session is missing. Reload the gallery.",
        401
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

    if (!supabaseUrl) {
      console.error("Supabase URL is not configured.");

      return errorResponse(
        "Unable to prepare this download.",
        500
      );
    }

    const { data: signedFile, error: signedUrlError } =
      await admin.storage
        .from("photo-originals")
        .createSignedUrl(
          photo.storage_key,
          60,
          {
            download: photo.file_name,
          }
        );

    if (signedUrlError || !signedFile?.signedUrl) {
      console.error(
        "Original photo signing failed:",
        signedUrlError
      );

      return errorResponse(
        "Unable to prepare this download.",
        500
      );
    }

    if (
      !isValidSignedUrl(
        signedFile.signedUrl,
        supabaseUrl
      )
    ) {
      console.error(
        "Unexpected signed download URL destination:",
        photo.id
      );

      return errorResponse(
        "Unable to validate this download.",
        500
      );
    }

    const recorded = await recordGalleryActivity({
      studioId: share.studio_id,
      galleryId: share.gallery_id,
      shareId: share.id,
      photoId: photo.id,
      activityType: "photo_download",
      visitorId: visitorHash,
      metadata: {
        source: "public_gallery",
        fileName: photo.file_name,
      },
    });

    if (!recorded) {
      console.error(
        "Download activity could not be recorded:",
        photo.id
      );
    }

    const redirectResponse = NextResponse.redirect(
      signedFile.signedUrl,
      302
    );

    redirectResponse.headers.set(
      "Cache-Control",
      "private, no-store, max-age=0"
    );

    redirectResponse.headers.set(
      "Pragma",
      "no-cache"
    );

    return redirectResponse;
  } catch (error) {
    console.error("Public photo download error:", error);

    return errorResponse(
      "Unable to download this photograph.",
      500
    );
  }
}
