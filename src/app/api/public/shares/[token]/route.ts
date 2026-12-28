
import {
  createHash,
  createHmac,
  scrypt,
  timingSafeEqual,
} from "crypto";

import { NextRequest, NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";
import { ensureVisitorCookie } from "@/lib/public-gallery/visitor";
import { consumePublicRateLimit } from "@/lib/public-gallery/rate-limit";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const SESSION_DURATION = 30 * 60;
const PHOTO_LIMIT = 100;

const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

type RouteContext = {
  params: Promise<{ token: string }>;
};

type GalleryPhoto = {
  id: string;
  file_name: string | null;
  media_type: string | null;
  width: number | null;
  height: number | null;
  sort_order: number | null;
  preview_key: string | null;
  thumbnail_key: string | null;
};

function response(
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

  return response(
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

function getCookieName(tokenHash: string) {
  return `pt_share_${tokenHash.slice(0, 12)}`;
}

function createSessionSignature(
  tokenHash: string,
  expiresAt: number
) {
  return createHmac("sha256", getSessionSecret())
    .update(`${tokenHash}.${expiresAt}`)
    .digest("hex");
}

function hasValidSession(
  request: NextRequest,
  tokenHash: string
) {
  const cookieValue = request.cookies.get(
    getCookieName(tokenHash)
  )?.value;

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

  const expected = createSessionSignature(tokenHash, expiresAt);

  return safeCompare(
    Buffer.from(signature, "hex"),
    Buffer.from(expected, "hex")
  );
}

function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split("$");

  if (
    parts.length !== 3 ||
    parts[0] !== "scrypt" ||
    !/^[0-9a-f]{32}$/i.test(parts[1]) ||
    !/^[0-9a-f]{128}$/i.test(parts[2])
  ) {
    return Promise.resolve(false);
  }

  const salt = parts[1];
  const expected = Buffer.from(parts[2], "hex");

  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(safeCompare(derivedKey, expected));
    });
  });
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

function isValidStorageKey(
  key: unknown,
  studioId: string,
  galleryId: string
): key is string {
  if (
    typeof key !== "string" ||
    key.length > 512
  ) {
    return false;
  }

  const expectedPrefix = `${studioId}/${galleryId}/`;

  if (!key.startsWith(expectedPrefix)) {
    return false;
  }

  const filename = key.slice(expectedPrefix.length);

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
      signed.pathname.startsWith(
        "/storage/v1/object/sign/"
      )
    );
  } catch {
    return false;
  }
}

function validToken(token: string) {
  return TOKEN_REGEX.test(token);
}

async function getShare(token: string) {
  const tokenHash = hashToken(token);
  const admin = createAdminClient();

  const { data: share, error } = await admin
    .from("gallery_shares")
    .select(`
      id,
      studio_id,
      gallery_id,
      password_hash,
      allow_download,
      allow_favorites,
      allow_comments,
      allow_proofing,
      expires_at,
      status
    `)
    .eq("share_token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    console.error("Public share lookup failed:", error);
    throw new Error("Unable to validate gallery share.");
  }

  if (!share) {
    return null;
  }

  return {
    share,
    tokenHash,
    admin,
  };
}

async function createPhotoUrl(
  admin: ReturnType<typeof createAdminClient>,
  bucket: "photo-previews" | "photo-thumbnails",
  storageKey: string,
  photoId: string,
  supabaseUrl: string
): Promise<string | null> {
  try {
    const { data, error } = await admin.storage
      .from(bucket)
      .createSignedUrl(storageKey, 60);

    if (error || !data?.signedUrl) {
      console.error(
        `${bucket} signing failed:`,
        photoId,
        error
      );

      return null;
    }

    if (!isValidSignedUrl(data.signedUrl, supabaseUrl)) {
      console.error(
        `Unexpected ${bucket} signed URL destination:`,
        photoId
      );

      return null;
    }

    return data.signedUrl;
  } catch (error) {
    console.error(
      `${bucket} signing unexpectedly failed:`,
      photoId,
      error
    );

    return null;
  }
}

async function getGalleryResponse(
  request: NextRequest,
  token: string,
  requirePasswordSession = true
) {
  const result = await getShare(token);

  if (!result) {
    return response(
      { success: false, error: "Gallery link not found." },
      404
    );
  }

  const { share, tokenHash, admin } = result;

  if (share.status !== "active") {
    return response(
      {
        success: false,
        error: "This gallery link is no longer active.",
      },
      410
    );
  }

  const expiryStatus = getExpiryStatus(share.expires_at);

  if (expiryStatus === "invalid") {
    console.error("Invalid share expiry:", share.id);

    return response(
      {
        success: false,
        error: "Unable to validate gallery access.",
      },
      500
    );
  }

  if (expiryStatus === "expired") {
    return response(
      {
        success: false,
        error: "This gallery link has expired.",
      },
      410
    );
  }

  if (
    requirePasswordSession &&
    share.password_hash &&
    !hasValidSession(request, tokenHash)
  ) {
    return response(
      {
        success: false,
        passwordRequired: true,
        error: "A gallery password is required.",
      },
      423
    );
  }

  const {
    data: gallery,
    error: galleryError,
  } = await admin
    .from("galleries")
    .select("id, studio_id, title, status")
    .eq("id", share.gallery_id)
    .eq("studio_id", share.studio_id)
    .maybeSingle();

  if (galleryError) {
    console.error("Shared gallery lookup failed:", galleryError);

    return response(
      { success: false, error: "Gallery is unavailable." },
      500
    );
  }

  if (!gallery || gallery.status === "archived") {
    return response(
      { success: false, error: "Gallery is unavailable." },
      404
    );
  }

  const {
    data: photos,
    error: photosError,
  } = await admin
    .from("photos")
    .select(`
      id,
      file_name,
      media_type,
      width,
      height,
      sort_order,
      preview_key,
      thumbnail_key
    `)
    .eq("gallery_id", share.gallery_id)
    .eq("studio_id", share.studio_id)
    .eq("processing_status", "ready")
    .order("sort_order", { ascending: true })
    .limit(PHOTO_LIMIT);

  if (photosError) {
    console.error("Shared photo lookup failed:", photosError);

    return response(
      { success: false, error: "Unable to load gallery photos." },
      500
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!supabaseUrl) {
    console.error("Supabase URL is not configured.");

    return response(
      { success: false, error: "Gallery is temporarily unavailable." },
      500
    );
  }

  const photoResults = await Promise.all(
    ((photos ?? []) as GalleryPhoto[]).map(async (photo) => {
      let previewUrl: string | null = null;
      let thumbnailUrl: string | null = null;

      const previewKeyValid =
        photo.preview_key === null ||
        isValidStorageKey(
          photo.preview_key,
          share.studio_id,
          share.gallery_id
        );

      const thumbnailKeyValid =
        photo.thumbnail_key === null ||
        isValidStorageKey(
          photo.thumbnail_key,
          share.studio_id,
          share.gallery_id
        );

      if (!previewKeyValid || !thumbnailKeyValid) {
        console.error(
          "Public gallery storage path validation failed:",
          { photoId: photo.id }
        );
      }

      const signingTasks: Promise<void>[] = [];

      if (photo.preview_key && previewKeyValid) {
        signingTasks.push(
          createPhotoUrl(
            admin,
            "photo-previews",
            photo.preview_key,
            photo.id,
            supabaseUrl
          ).then((url) => {
            previewUrl = url;
          })
        );
      }

      if (photo.thumbnail_key && thumbnailKeyValid) {
        signingTasks.push(
          createPhotoUrl(
            admin,
            "photo-thumbnails",
            photo.thumbnail_key,
            photo.id,
            supabaseUrl
          ).then((url) => {
            thumbnailUrl = url;
          })
        );
      }

      await Promise.all(signingTasks);

      return {
        id: photo.id,
        fileName: photo.file_name,
        mediaType: photo.media_type,
        width: photo.width,
        height: photo.height,
        previewUrl,
        thumbnailUrl,
      };
    })
  );

  const {
    error: accessUpdateError,
  } = await admin
    .from("gallery_shares")
    .update({
      last_accessed_at: new Date().toISOString(),
    })
    .eq("id", share.id)
    .eq("studio_id", share.studio_id);

  if (accessUpdateError) {
    console.error(
      "Share access timestamp update failed:",
      accessUpdateError
    );
  }

  const galleryResponse = response({
    success: true,
    gallery: {
      id: gallery.id,
      title: gallery.title,
      photoCount: photoResults.length,
      photos: photoResults,
    },
    permissions: {
      allowDownload: share.allow_download,
      allowFavorites: share.allow_favorites,
      allowComments: share.allow_comments,
      allowProofing: share.allow_proofing,
    },
  });

  ensureVisitorCookie(request, galleryResponse, token);

  return galleryResponse;
}

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token } = await context.params;

    if (!validToken(token)) {
      return response(
        { success: false, error: "Invalid gallery link." },
        400
      );
    }

    const rateLimitResponse = await checkRateLimit(
      request,
      token,
      "public_gallery_get",
      120,
      60
    );

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    return await getGalleryResponse(request, token);
  } catch (error) {
    console.error("Public gallery GET error:", error);

    return response(
      { success: false, error: "Unable to open this gallery." },
      500
    );
  }
}

export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { token } = await context.params;

    if (!validToken(token)) {
      return response(
        { success: false, error: "Invalid gallery link." },
        400
      );
    }

    const rateLimitResponse = await checkRateLimit(
      request,
      token,
      "public_gallery_password",
      5,
      600
    );

    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const body = await parsePublicJsonBody(request);
    const password = body?.password;

    if (
      !body ||
      Object.keys(body).length !== 1 ||
      typeof password !== "string" ||
      password.length < 1 ||
      password.length > 128
    ) {
      return response(
        { success: false, error: "Invalid password request." },
        400
      );
    }

    const result = await getShare(token);

    if (!result) {
      return response(
        { success: false, error: "Gallery link not found." },
        404
      );
    }

    const { share, tokenHash } = result;

    if (share.status !== "active") {
      return response(
        {
          success: false,
          error: "This gallery link is no longer active.",
        },
        410
      );
    }

    const expiryStatus = getExpiryStatus(share.expires_at);

    if (expiryStatus === "invalid") {
      console.error("Invalid share expiry:", share.id);

      return response(
        {
          success: false,
          error: "Unable to validate gallery access.",
        },
        500
      );
    }

    if (expiryStatus === "expired") {
      return response(
        { success: false, error: "This gallery link has expired." },
        410
      );
    }

    if (!share.password_hash) {
      return response(
        {
          success: false,
          error: "This gallery does not require a password.",
        },
        400
      );
    }

    const passwordValid = await verifyPassword(
      password,
      share.password_hash
    );

    if (!passwordValid) {
      return response(
        { success: false, error: "Incorrect gallery password." },
        401
      );
    }

    const expiresAt =
      Math.floor(Date.now() / 1000) + SESSION_DURATION;

    const signature = createSessionSignature(
      tokenHash,
      expiresAt
    );

    const resultResponse = await getGalleryResponse(
      request,
      token,
      false
    );

    if (resultResponse.status !== 200) {
      return resultResponse;
    }

    resultResponse.cookies.set(
      getCookieName(tokenHash),
      `${expiresAt}.${signature}`,
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: `/api/public/shares/${token}`,
        maxAge: SESSION_DURATION,
      }
    );

    return resultResponse;
  } catch (error) {
    console.error("Public gallery password error:", error);

    return response(
      { success: false, error: "Unable to unlock this gallery." },
      500
    );
  }
}
