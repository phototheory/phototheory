
import {
  randomBytes,
  createHash,
  scrypt,
} from "crypto";
import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  normalizeGalleryShareRequest,
  toGalleryShareSummary,
} from "@/lib/galleries/shares";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

function jsonResponse(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");

  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(`scrypt$${salt}$${derivedKey.toString("hex")}`);
    });
  });
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

async function authorizeGallery(galleryId: string) {
  if (!isValidUuid(galleryId)) {
    return {
      error: jsonResponse(
        { success: false, error: "Invalid gallery ID." },
        400
      ),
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
    };
  }

  const { data: gallery, error: galleryError } = await supabase
    .from("galleries")
    .select("id, studio_id")
    .eq("id", galleryId)
    .maybeSingle();

  if (galleryError) {
    console.error("Gallery share lookup failed:", galleryError);
    return {
      error: jsonResponse(
        { success: false, error: "Unable to verify gallery access." },
        500
      ),
    };
  }

  if (!gallery) {
    return {
      error: jsonResponse(
        { success: false, error: "Gallery not found or inaccessible." },
        404
      ),
    };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("studio_members")
    .select("role, status")
    .eq("studio_id", gallery.studio_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    console.error("Gallery studio membership lookup failed:", membershipError);
    return {
      error: jsonResponse(
        { success: false, error: "Unable to verify studio access." },
        500
      ),
    };
  }

  if (!membership) {
    return {
      error: jsonResponse(
        { success: false, error: "Studio access denied." },
        403
      ),
    };
  }

  const role = membership.role;

  if (!["owner", "admin", "photographer"].includes(role)) {
    return {
      error: jsonResponse(
        { success: false, error: "You are not authorized." },
        403
      ),
    };
  }

  return {
    supabase,
    user,
    gallery,
    role,
  };
}

// GET: List gallery shares.
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);

    if ("error" in access) return access.error;

    const admin = createAdminClient();

    const { data: shares, error } = await admin
      .from("gallery_shares")
      .select(`
        id,
        gallery_id,
        recipient_name,
        recipient_email,
        password_hash,
        allow_download,
        allow_favorites,
        allow_comments,
        allow_proofing,
        expires_at,
        status,
        created_at,
        updated_at,
        last_accessed_at
      `)
      .eq("gallery_id", access.gallery.id)
      .eq("studio_id", access.gallery.studio_id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      console.error("Gallery share listing failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to load gallery shares." },
        500
      );
    }

    const safeShares = (shares || []).map((share) =>
      toGalleryShareSummary(share)
    );

    return jsonResponse({
      success: true,
      total: safeShares.length,
      shares: safeShares,
    });
  } catch (error) {
    console.error("Gallery share listing error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}

// POST: Create a new gallery share.
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);

    if ("error" in access) return access.error;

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

    const normalizedRequest = normalizeGalleryShareRequest(body);

    if (!normalizedRequest.ok) {
      return jsonResponse(
        { success: false, error: normalizedRequest.error },
        400
      );
    }

    const {
      recipientName,
      recipientEmail,
      password,
      expiresAt,
      allowDownload,
      allowFavorites,
      allowComments,
      allowProofing,
    } = normalizedRequest.value;

    const shareToken = randomBytes(32).toString("base64url");
    const shareTokenHash = hashToken(shareToken);
    const passwordHash = password
      ? await hashPassword(password)
      : null;

    const admin = createAdminClient();

    const { data: share, error: insertError } = await admin
      .from("gallery_shares")
      .insert({
        studio_id: access.gallery.studio_id,
        gallery_id: access.gallery.id,
        share_token_hash: shareTokenHash,
        recipient_name: recipientName,
        recipient_email: recipientEmail,
        password_hash: passwordHash,
        allow_download: allowDownload,
        allow_favorites: allowFavorites,
        allow_comments: allowComments,
        allow_proofing: allowProofing,
        expires_at: expiresAt,
        status: "active",
        created_by: access.user.id,
      })
      .select(`
        id,
        gallery_id,
        recipient_name,
        recipient_email,
        allow_download,
        allow_favorites,
        allow_comments,
        allow_proofing,
        expires_at,
        status,
        created_at
      `)
      .single();

    if (insertError || !share) {
      console.error("Gallery share creation failed:", insertError);

      return jsonResponse(
        { success: false, error: "Unable to create gallery share." },
        500
      );
    }

    const baseUrl =
      process.env.NEXT_PUBLIC_SITE_URL ||
      request.nextUrl.origin;

    const shareUrl = new URL(
      `/share/${shareToken}`,
      baseUrl
    ).toString();

    return jsonResponse(
      {
        success: true,
        share: {
          id: share.id,
          galleryId: share.gallery_id,
          recipientName: share.recipient_name,
          recipientEmail: share.recipient_email,
          allowDownload: share.allow_download,
          allowFavorites: share.allow_favorites,
          allowComments: share.allow_comments,
          allowProofing: share.allow_proofing,
          expiresAt: share.expires_at,
          status: share.status,
          createdAt: share.created_at,
          shareUrl,
        },
      },
      201
    );
  } catch (error) {
    console.error("Gallery sharing API error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}

// DELETE: Revoke a gallery share.
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ galleryId: string }> }
) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);

    if ("error" in access) return access.error;

    if (!["owner", "admin"].includes(access.role)) {
      return jsonResponse(
        {
          success: false,
          error: "Only studio owners and admins can revoke share links.",
        },
        403
      );
    }

    const shareId = request.nextUrl.searchParams.get("shareId");

    if (!shareId || !isValidUuid(shareId)) {
      return jsonResponse(
        { success: false, error: "A valid share ID is required." },
        400
      );
    }

    const admin = createAdminClient();

    const { data: revokedShare, error } = await admin
      .from("gallery_shares")
      .update({
        status: "revoked",
        updated_at: new Date().toISOString(),
      })
      .eq("id", shareId)
      .eq("gallery_id", access.gallery.id)
      .eq("studio_id", access.gallery.studio_id)
      .eq("status", "active")
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("Gallery share revocation failed:", error);

      return jsonResponse(
        { success: false, error: "Unable to revoke gallery share." },
        500
      );
    }

    if (!revokedShare) {
      return jsonResponse(
        {
          success: false,
          error: "Active share not found. It may already be revoked.",
        },
        404
      );
    }

    return jsonResponse({
      success: true,
      message: "Gallery share revoked successfully.",
      shareId: revokedShare.id,
    });
  } catch (error) {
    console.error("Gallery share revocation error:", error);

    return jsonResponse(
      { success: false, error: "An unexpected server error occurred." },
      500
    );
  }
}
