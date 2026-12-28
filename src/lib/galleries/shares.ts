export type GalleryShareRequest = {
  recipientName?: unknown;
  recipientEmail?: unknown;
  password?: unknown;
  expiresAt?: unknown;
  allowDownload?: unknown;
  allowFavorites?: unknown;
  allowComments?: unknown;
  allowProofing?: unknown;
};

export type NormalizedGalleryShareRequest = {
  recipientName: string | null;
  recipientEmail: string | null;
  password: string;
  expiresAt: string | null;
  allowDownload: boolean;
  allowFavorites: boolean;
  allowComments: boolean;
  allowProofing: boolean;
};

type ShareRequestResult =
  | { ok: true; value: NormalizedGalleryShareRequest }
  | { ok: false; error: string };

export function normalizeGalleryShareRequest(
  input: unknown,
  now = Date.now()
): ShareRequestResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "A valid share request is required." };
  }

  const body = input as GalleryShareRequest;

  for (const field of [
    "recipientName",
    "recipientEmail",
    "password",
  ] as const) {
    if (body[field] !== undefined && typeof body[field] !== "string") {
      return { ok: false, error: `Invalid ${field} value.` };
    }
  }

  for (const field of [
    "allowDownload",
    "allowFavorites",
    "allowComments",
    "allowProofing",
  ] as const) {
    if (body[field] !== undefined && typeof body[field] !== "boolean") {
      return { ok: false, error: `Invalid ${field} value.` };
    }
  }

  const recipientName =
    typeof body.recipientName === "string"
      ? body.recipientName.trim() || null
      : null;

  const recipientEmail =
    typeof body.recipientEmail === "string"
      ? body.recipientEmail.trim().toLowerCase() || null
      : null;

  const password =
    typeof body.password === "string" ? body.password : "";

  if (recipientName && recipientName.length > 150) {
    return { ok: false, error: "Recipient name is too long." };
  }

  if (
    recipientEmail &&
    (recipientEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail))
  ) {
    return { ok: false, error: "Invalid recipient email." };
  }

  if (password && (password.length < 8 || password.length > 128)) {
    return {
      ok: false,
      error: "Password must contain between 8 and 128 characters.",
    };
  }

  let expiresAt: string | null = null;

  if (body.expiresAt !== undefined && body.expiresAt !== null) {
    if (typeof body.expiresAt !== "string") {
      return { ok: false, error: "Expiration must be a valid future date." };
    }

    if (body.expiresAt) {
      const parsedExpiration = new Date(body.expiresAt);

      if (
        Number.isNaN(parsedExpiration.getTime()) ||
        parsedExpiration.getTime() <= now
      ) {
        return {
          ok: false,
          error: "Expiration must be a valid future date.",
        };
      }

      expiresAt = parsedExpiration.toISOString();
    }
  }

  return {
    ok: true,
    value: {
      recipientName,
      recipientEmail,
      password,
      expiresAt,
      allowDownload: body.allowDownload === true,
      allowFavorites: body.allowFavorites !== false,
      allowComments: body.allowComments !== false,
      allowProofing: body.allowProofing === true,
    },
  };
}

export type GalleryShareSummaryRow = {
  id: string;
  gallery_id: string;
  recipient_name: string | null;
  recipient_email: string | null;
  password_hash: string | null;
  allow_download: boolean;
  allow_favorites: boolean;
  allow_comments: boolean;
  allow_proofing: boolean;
  expires_at: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  last_accessed_at: string | null;
};

export function toGalleryShareSummary(
  share: GalleryShareSummaryRow,
  now = Date.now()
) {
  const isExpired =
    share.expires_at !== null &&
    new Date(share.expires_at).getTime() <= now;

  return {
    id: share.id,
    galleryId: share.gallery_id,
    recipientName: share.recipient_name,
    recipientEmail: share.recipient_email,
    passwordProtected: Boolean(share.password_hash),
    allowDownload: share.allow_download,
    allowFavorites: share.allow_favorites,
    allowComments: share.allow_comments,
    allowProofing: share.allow_proofing,
    expiresAt: share.expires_at,
    status: share.status === "active" && isExpired ? "expired" : share.status,
    createdAt: share.created_at,
    updatedAt: share.updated_at,
    lastAccessedAt: share.last_accessed_at,
  };
}