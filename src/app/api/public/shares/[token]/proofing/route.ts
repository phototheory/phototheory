
import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "crypto";

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getVisitorHash } from "@/lib/public-gallery/visitor";
import { consumePublicRateLimit } from "@/lib/public-gallery/rate-limit";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

type RouteContext = {
  params: Promise<{ token: string }>;
};

type ProofingStatus =
  | "pending"
  | "approved"
  | "revision_requested";

const VALID_STATUSES: ProofingStatus[] = [
  "pending",
  "approved",
  "revision_requested",
];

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

function validToken(token: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

function validUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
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
    { "Retry-After": String(retryAfter) }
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

  const tokenHash = hashToken(token);
  const admin = createAdminClient();

  const { data: share, error } = await admin
    .from("gallery_shares")
    .select(`
      id,
      studio_id,
      gallery_id,
      password_hash,
      allow_proofing,
      expires_at,
      status
    `)
    .eq("share_token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    console.error("Proofing share lookup failed:", error);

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
        { success: false, error: "This gallery link is no longer active." },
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
    console.error("Invalid proofing share expiry:", share.id);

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

  if (!share.allow_proofing) {
    return {
      error: jsonResponse(
        {
          success: false,
          error: "Photo proofing is disabled for this gallery.",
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
    console.error("Proofing photo lookup failed:", error);
  }

  return {
    photo: data,
    error,
  };
}

function isValidStoredStatus(
  value: unknown
): value is ProofingStatus {
  return (
    typeof value === "string" &&
    VALID_STATUSES.includes(value as ProofingStatus)
  );
}

function isValidStoredRevisionNote(
  value: unknown
): value is string | null {
  return (
    value === null ||
    (typeof value === "string" && value.length <= 2000)
  );
}

// GET: Retrieve only this visitor's proofing decisions.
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
      "proofing-get",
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
      .from("gallery_photo_proofing")
      .select(`
        id,
        photo_id,
        status,
        revision_note,
        selected_for_album,
        created_at,
        updated_at
      `)
      .eq("share_id", share.id)
      .eq("studio_id", share.studio_id)
      .eq("gallery_id", share.gallery_id)
      .eq("visitor_hash", visitorHash)
      .order("updated_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Proofing records lookup failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to load photo decisions." },
        500
      );
    }

    const records = data ?? [];

    for (const item of records) {
      if (
        !isValidStoredStatus(item.status) ||
        !isValidStoredRevisionNote(item.revision_note)
      ) {
        console.error(
          "Invalid stored proofing record:",
          item.id
        );

        return jsonResponse(
          { success: false, error: "Unable to load photo decisions." },
          500
        );
      }
    }

    return jsonResponse({
      success: true,
      proofing: records.map((item) => ({
        id: item.id,
        photoId: item.photo_id,
        status: item.status,
        revisionNote: item.revision_note,
        selectedForAlbum: item.selected_for_album,
        createdAt: item.created_at,
        updatedAt: item.updated_at,
      })),
    });
  } catch (error) {
    console.error("Public proofing GET error:", error);

    return jsonResponse(
      { success: false, error: "Unable to load photo decisions." },
      500
    );
  }
}

// POST: Save a photo decision or album selection.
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
      "proofing-post",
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

    if (!body) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid request body or request body too large.",
        },
        400
      );
    }

    const allowedFields = [
      "photoId",
      "status",
      "revisionNote",
      "selectedForAlbum",
    ];

    if (
      Object.keys(body).some(
        (key) => !allowedFields.includes(key)
      )
    ) {
      return jsonResponse(
        { success: false, error: "Unsupported request field." },
        400
      );
    }

    const photoId = body.photoId;

    if (
      typeof photoId !== "string" ||
      !validUuid(photoId)
    ) {
      return jsonResponse(
        { success: false, error: "A valid photo ID is required." },
        400
      );
    }

    const hasStatus = body.status !== undefined;
    const hasRevisionNote = body.revisionNote !== undefined;
    const hasAlbumSelection = body.selectedForAlbum !== undefined;

    if (!hasStatus && !hasRevisionNote && !hasAlbumSelection) {
      return jsonResponse(
        { success: false, error: "No proofing changes were provided." },
        400
      );
    }

    if (
      hasStatus &&
      (
        typeof body.status !== "string" ||
        !VALID_STATUSES.includes(body.status as ProofingStatus)
      )
    ) {
      return jsonResponse(
        { success: false, error: "Invalid proofing status." },
        400
      );
    }

    if (
      hasAlbumSelection &&
      typeof body.selectedForAlbum !== "boolean"
    ) {
      return jsonResponse(
        { success: false, error: "Invalid album selection." },
        400
      );
    }

    if (
      hasRevisionNote &&
      (
        typeof body.revisionNote !== "string" ||
        body.revisionNote.trim().length > 2000
      )
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Revision note must be 2000 characters or fewer.",
        },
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

    const {
      data: existing,
      error: existingError,
    } = await admin
      .from("gallery_photo_proofing")
      .select(`
        id,
        status,
        revision_note,
        selected_for_album
      `)
      .eq("share_id", share.id)
      .eq("studio_id", share.studio_id)
      .eq("gallery_id", share.gallery_id)
      .eq("photo_id", photoId)
      .eq("visitor_hash", visitorHash)
      .maybeSingle();

    if (existingError) {
      console.error(
        "Existing proofing lookup failed:",
        existingError
      );

      return jsonResponse(
        { success: false, error: "Unable to update photo decision." },
        500
      );
    }

    if (
      existing &&
      (
        !isValidStoredStatus(existing.status) ||
        !isValidStoredRevisionNote(existing.revision_note)
      )
    ) {
      console.error(
        "Invalid existing proofing record:",
        existing.id
      );

      return jsonResponse(
        { success: false, error: "Unable to update photo decision." },
        500
      );
    }

    const currentStatus: ProofingStatus =
      existing?.status ?? "pending";

    const nextStatus = hasStatus
      ? (body.status as ProofingStatus)
      : currentStatus;

    let nextRevisionNote = existing?.revision_note ?? null;

    if (hasStatus) {
      if (nextStatus === "revision_requested") {
        if (hasRevisionNote) {
          nextRevisionNote =
            (body.revisionNote as string).trim() || null;
        }

        if (!nextRevisionNote) {
          return jsonResponse(
            {
              success: false,
              error: "A note is required when requesting a revision.",
            },
            400
          );
        }
      } else {
        nextRevisionNote = null;
      }
    } else if (hasRevisionNote) {
      if (nextStatus !== "revision_requested") {
        return jsonResponse(
          {
            success: false,
            error: "Revision notes can only be changed for revision requests.",
          },
          400
        );
      }

      nextRevisionNote =
        (body.revisionNote as string).trim() || null;

      if (!nextRevisionNote) {
        return jsonResponse(
          {
            success: false,
            error: "A revision note cannot be empty.",
          },
          400
        );
      }
    }

    const nextAlbumSelection = hasAlbumSelection
      ? (body.selectedForAlbum as boolean)
      : existing?.selected_for_album ?? false;

    const {
      data: saved,
      error: saveError,
    } = await admin
      .from("gallery_photo_proofing")
      .upsert(
        {
          share_id: share.id,
          studio_id: share.studio_id,
          gallery_id: share.gallery_id,
          photo_id: photoId,
          visitor_hash: visitorHash,
          status: nextStatus,
          revision_note: nextRevisionNote,
          selected_for_album: nextAlbumSelection,
          updated_at: new Date().toISOString(),
        },
        {
          onConflict: "share_id,photo_id,visitor_hash",
        }
      )
      .select(`
        id,
        photo_id,
        status,
        revision_note,
        selected_for_album,
        created_at,
        updated_at
      `)
      .single();

    if (saveError || !saved) {
      console.error(
        "Proofing decision save failed:",
        saveError
      );

      return jsonResponse(
        { success: false, error: "Unable to save photo decision." },
        500
      );
    }

    return jsonResponse({
      success: true,
      proofing: {
        id: saved.id,
        photoId: saved.photo_id,
        status: saved.status,
        revisionNote: saved.revision_note,
        selectedForAlbum: saved.selected_for_album,
        createdAt: saved.created_at,
        updatedAt: saved.updated_at,
      },
    });
  } catch (error) {
    console.error("Public proofing POST error:", error);

    return jsonResponse(
      { success: false, error: "Unable to save photo decision." },
      500
    );
  }
}
