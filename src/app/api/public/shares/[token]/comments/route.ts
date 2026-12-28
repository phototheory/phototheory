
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

import {
  parseCommentPage,
  parsePublicJsonBody,
  PUBLIC_COMMENT_PAGE_SIZE,
} from "@/lib/public-gallery/request-validation";

type RouteContext = {
  params: Promise<{ token: string }>;
};

const TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_COMMENT_PAGE = 100_000;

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

  const retryAfter = Math.max(
    1,
    Math.ceil(
      (new Date(result.resetAt).getTime() - Date.now()) / 1000
    )
  );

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
      allow_comments,
      expires_at,
      status
    `)
    .eq("share_token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    console.error("Comment share lookup failed:", error);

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
    console.error("Invalid comment share expiry:", share.id);

    return {
      error: jsonResponse(
        { success: false, error: "Unable to validate gallery access." },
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

  if (!share.allow_comments) {
    return {
      error: jsonResponse(
        {
          success: false,
          error: "Comments are disabled for this gallery.",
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

async function photoBelongsToShare(
  admin: ReturnType<typeof createAdminClient>,
  photoId: string,
  share: {
    studio_id: string;
    gallery_id: string;
  }
) {
  const { data, error } = await admin
    .from("photos")
    .select("id")
    .eq("id", photoId)
    .eq("studio_id", share.studio_id)
    .eq("gallery_id", share.gallery_id)
    .eq("processing_status", "ready")
    .maybeSingle();

  if (error) {
    console.error("Comment photo lookup failed:", error);
  }

  return {
    photo: data,
    error,
  };
}

// GET: Retrieve comments for one photo.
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
      "comments-get",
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

    const { admin, share } = auth;

    const photoId = request.nextUrl.searchParams.get("photoId");

    if (!photoId || !validUuid(photoId)) {
      return jsonResponse(
        { success: false, error: "A valid photo ID is required." },
        400
      );
    }

    const page = parseCommentPage(
      request.nextUrl.searchParams.get("page")
    );

    if (
      page === null ||
      !Number.isSafeInteger(page) ||
      page < 0 ||
      page > MAX_COMMENT_PAGE
    ) {
      return jsonResponse(
        { success: false, error: "Invalid comment page." },
        400
      );
    }

    const start = page * PUBLIC_COMMENT_PAGE_SIZE;
    const end = start + PUBLIC_COMMENT_PAGE_SIZE;

    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end)
    ) {
      return jsonResponse(
        { success: false, error: "Invalid comment page." },
        400
      );
    }

    const photoResult = await photoBelongsToShare(
      admin,
      photoId,
      share
    );

    if (photoResult.error) {
      return jsonResponse(
        { success: false, error: "Unable to verify photo access." },
        500
      );
    }

    if (!photoResult.photo) {
      return jsonResponse(
        { success: false, error: "Photo not found in this gallery." },
        404
      );
    }

    // Supabase range endpoints are inclusive.
    // Fetch one extra row to determine whether another page exists.
    const { data, error } = await admin
      .from("gallery_share_comments")
      .select("id, photo_id, display_name, comment, created_at")
      .eq("share_id", share.id)
      .eq("studio_id", share.studio_id)
      .eq("gallery_id", share.gallery_id)
      .eq("photo_id", photoId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(start, end);

    if (error) {
      console.error("Comment retrieval failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to load comments." },
        500
      );
    }

    const rows = data ?? [];
    const hasMore = rows.length > PUBLIC_COMMENT_PAGE_SIZE;

    return jsonResponse({
      success: true,
      comments: rows.slice(0, PUBLIC_COMMENT_PAGE_SIZE),
      hasMore,
      page,
      nextPage: hasMore ? page + 1 : null,
    });
  } catch (error) {
    console.error("Public comments GET error:", error);

    return jsonResponse(
      { success: false, error: "Unable to load comments." },
      500
    );
  }
}

// POST: Add a comment to a photo.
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
      "comments-post",
      5,
      600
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

    if (!body) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid request body or request body too large.",
        },
        400
      );
    }

    const photoId = body.photoId;
    const displayNameInput = body.displayName;
    const commentInput = body.comment;

    if (
      Object.keys(body).some(
        (key) => !["photoId", "displayName", "comment"].includes(key)
      ) ||
      typeof photoId !== "string" ||
      !validUuid(photoId) ||
      typeof displayNameInput !== "string" ||
      typeof commentInput !== "string"
    ) {
      return jsonResponse(
        { success: false, error: "Please provide valid comment details." },
        400
      );
    }

    const displayName = displayNameInput.trim();
    const comment = commentInput.trim();

    if (displayName.length < 1 || displayName.length > 80) {
      return jsonResponse(
        {
          success: false,
          error: "Name must be between 1 and 80 characters.",
        },
        400
      );
    }

    if (
      comment.length < 1 ||
      comment.length > 2000 ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(comment)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Comment must be between 1 and 2000 valid characters.",
        },
        400
      );
    }

    if (/[\u0000-\u001F\u007F]/.test(displayName)) {
      return jsonResponse(
        { success: false, error: "Please enter a valid display name." },
        400
      );
    }

    const photoResult = await photoBelongsToShare(
      admin,
      photoId,
      share
    );

    if (photoResult.error) {
      return jsonResponse(
        { success: false, error: "Unable to verify photo access." },
        500
      );
    }

    if (!photoResult.photo) {
      return jsonResponse(
        { success: false, error: "Photo not found in this gallery." },
        404
      );
    }

    const cutoff = new Date(
      Date.now() - 10 * 60 * 1000
    ).toISOString();

    const { count, error: rateLimitError } = await admin
      .from("gallery_share_comments")
      .select("id", { count: "exact", head: true })
      .eq("share_id", share.id)
      .eq("visitor_hash", visitorHash)
      .gte("created_at", cutoff);

    if (rateLimitError || count === null) {
      console.error(
        "Comment rate-limit lookup failed:",
        rateLimitError
      );

      return jsonResponse(
        {
          success: false,
          error: "Unable to submit comment. Please try again.",
        },
        500
      );
    }

    if (count >= 10) {
      return jsonResponse(
        {
          success: false,
          error: "You've reached the comment limit. Please try again later.",
        },
        429
      );
    }

    const { data, error } = await admin
      .from("gallery_share_comments")
      .insert({
        share_id: share.id,
        studio_id: share.studio_id,
        gallery_id: share.gallery_id,
        photo_id: photoId,
        visitor_hash: visitorHash,
        display_name: displayName,
        comment,
      })
      .select("id, photo_id, display_name, comment, created_at")
      .single();

    if (error || !data) {
      console.error("Comment creation failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to save comment." },
        500
      );
    }

    await recordGalleryActivity({
      studioId: share.studio_id,
      galleryId: share.gallery_id,
      shareId: share.id,
      photoId,
      activityType: "comment_added",
      visitorId: visitorHash,
      visitorName: displayName,
      metadata: {
        source: "public_gallery",
        commentId: data.id,
      },
    });

    return jsonResponse(
      {
        success: true,
        comment: data,
      },
      201
    );
  } catch (error) {
    console.error("Public comments POST error:", error);

    return jsonResponse(
      { success: false, error: "Unable to save comment." },
      500
    );
  }
}

// DELETE: A visitor can delete only their own comment.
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
      "comments-delete",
      10,
      600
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

    if (!body) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid request body or request body too large.",
        },
        400
      );
    }

    if (
      Object.keys(body).some((key) => key !== "commentId")
    ) {
      return jsonResponse(
        { success: false, error: "Invalid comment." },
        400
      );
    }

    const commentId = body.commentId;

    if (
      typeof commentId !== "string" ||
      !validUuid(commentId)
    ) {
      return jsonResponse(
        { success: false, error: "Invalid comment." },
        400
      );
    }

    const { data, error } = await admin
      .from("gallery_share_comments")
      .delete()
      .eq("id", commentId)
      .eq("share_id", share.id)
      .eq("studio_id", share.studio_id)
      .eq("gallery_id", share.gallery_id)
      .eq("visitor_hash", visitorHash)
      .select("id, photo_id, display_name")
      .maybeSingle();

    if (error) {
      console.error("Comment deletion failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to delete comment." },
        500
      );
    }

    if (!data) {
      return jsonResponse(
        {
          success: false,
          error: "Comment not found or you cannot delete it.",
        },
        404
      );
    }

    await recordGalleryActivity({
      studioId: share.studio_id,
      galleryId: share.gallery_id,
      shareId: share.id,
      photoId: data.photo_id,
      activityType: "comment_deleted",
      visitorId: visitorHash,
      visitorName: data.display_name,
      metadata: {
        source: "public_gallery",
        commentId: data.id,
      },
    });

    return jsonResponse({
      success: true,
      deletedCommentId: data.id,
    });
  } catch (error) {
    console.error("Public comments DELETE error:", error);

    return jsonResponse(
      { success: false, error: "Unable to delete comment." },
      500
    );
  }
}
