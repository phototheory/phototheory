import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NOTICE_VERSION = "phototheory-face-search-v1";
const CONSENT_METHODS = ["signed_form", "other"] as const;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function parseConsentExpiry(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };

  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const parsed = new Date(isDateOnly ? `${value}T23:59:59.999Z` : value);
  if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now()) return { ok: false };
  if (isDateOnly && parsed.toISOString().slice(0, 10) !== value) return { ok: false };

  return { ok: true, value: parsed.toISOString() };
}

async function authorizeGallery(galleryId: string) {
  if (!UUID_REGEX.test(galleryId)) {
    return { error: jsonResponse({ success: false, error: "Invalid gallery ID." }, 400) };
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: jsonResponse({ success: false, error: "Authentication required." }, 401) };
  }

  const { data: gallery, error: galleryError } = await supabase
    .from("galleries")
    .select("id, studio_id, status")
    .eq("id", galleryId)
    .maybeSingle();

  if (galleryError) {
    console.error("Face consent gallery lookup failed:", galleryError);
    return { error: jsonResponse({ success: false, error: "Unable to verify gallery access." }, 500) };
  }

  if (!gallery) {
    return { error: jsonResponse({ success: false, error: "Gallery not found." }, 404) };
  }

  if (gallery.status === "archived") {
    return { error: jsonResponse({ success: false, error: "Archived galleries cannot manage face-search consent." }, 409) };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("studio_members")
    .select("role")
    .eq("studio_id", gallery.studio_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    console.error("Face consent membership lookup failed:", membershipError);
    return { error: jsonResponse({ success: false, error: "Unable to verify studio access." }, 500) };
  }

  if (!membership) {
    return { error: jsonResponse({ success: false, error: "Studio access denied." }, 403) };
  }

  if (!["owner", "admin", "photographer"].includes(membership.role)) {
    return { error: jsonResponse({ success: false, error: "You are not authorized to manage face-search consent." }, 403) };
  }

  return { gallery, user };
}

type RouteContext = { params: Promise<{ galleryId: string }> };

// GET: List anonymous consent records for this gallery.
export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);
    if ("error" in access) return access.error;

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("face_search_consents")
      .select("id, subject_ref, consent_status, consent_method, privacy_notice_version, consented_at, withdrawn_at, expires_at, evidence_file_name, evidence_mime_type, evidence_size_bytes, created_at")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", access.gallery.id)
      .order("created_at", { ascending: true })
      .limit(200);

    if (error) {
      console.error("Face consent listing failed:", error);
      return jsonResponse({ success: false, error: "Unable to load face-search consent records." }, 500);
    }

    return jsonResponse({ success: true, consents: data ?? [] });
  } catch (error) {
    console.error("Face consent GET failed:", error);
    return jsonResponse({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}

// POST: Create an anonymous pending subject record.
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);
    if ("error" in access) return access.error;

    const body = await parsePublicJsonBody(request, 8 * 1024);
    if (!body || body.action !== "create_subject") {
      return jsonResponse({ success: false, error: "Invalid request." }, 400);
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("face_search_consents")
      .insert({
        studio_id: access.gallery.studio_id,
        gallery_id: access.gallery.id,
        consent_status: "pending",
      })
      .select("id, subject_ref, consent_status, consent_method, privacy_notice_version, consented_at, withdrawn_at, expires_at, evidence_file_name, evidence_mime_type, evidence_size_bytes, created_at")
      .single();

    if (error || !data) {
      console.error("Face consent subject creation failed:", error);
      return jsonResponse({ success: false, error: "Unable to create the subject record." }, 500);
    }

    return jsonResponse({ success: true, consent: data }, 201);
  } catch (error) {
    console.error("Face consent POST failed:", error);
    return jsonResponse({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}

// PATCH: Record documented consent or withdraw it. A withdrawn record is terminal.
export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId } = await context.params;
    const access = await authorizeGallery(galleryId);
    if ("error" in access) return access.error;

    const body = await parsePublicJsonBody(request, 8 * 1024);
    if (!body || typeof body.subjectRef !== "string" || !UUID_REGEX.test(body.subjectRef)) {
      return jsonResponse({ success: false, error: "A valid subject reference is required." }, 400);
    }

    const admin = createAdminClient();
    const baseQuery = () => admin
      .from("face_search_consents")
      .select("id, subject_ref, consent_status, consent_method, privacy_notice_version, consented_at, withdrawn_at, expires_at, evidence_storage_key, evidence_file_name, evidence_mime_type, evidence_size_bytes, created_at")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", access.gallery.id)
      .eq("subject_ref", body.subjectRef);

    if (body.action === "grant_consent") {
      if (
        body.confirmed !== true ||
        typeof body.consentMethod !== "string" ||
        !CONSENT_METHODS.includes(body.consentMethod as (typeof CONSENT_METHODS)[number])
      ) {
        return jsonResponse({
          success: false,
          error: "Confirm that documented consent was received and choose a valid consent method.",
        }, 400);
      }

      const expiry = parseConsentExpiry(body.expiresAt);
      if (!expiry.ok) {
        return jsonResponse({ success: false, error: "Choose a valid future consent expiry date, or leave it blank for no expiry." }, 400);
      }

      const { data: existing, error: lookupError } = await baseQuery().maybeSingle();
      if (lookupError) {
        console.error("Face consent lookup failed:", lookupError);
        return jsonResponse({ success: false, error: "Unable to verify the subject record." }, 500);
      }
      if (!existing) {
        return jsonResponse({ success: false, error: "Subject record not found." }, 404);
      }
      if (existing.consent_status !== "pending") {
        return jsonResponse({ success: false, error: "Only pending consent records can be granted. Withdrawn records cannot be reactivated." }, 409);
      }
      if (!existing.evidence_storage_key) {
        return jsonResponse({ success: false, error: "Upload the documented consent evidence before recording permission." }, 409);
      }

      const { data, error } = await admin
        .from("face_search_consents")
        .update({
          consent_status: "granted",
          consent_method: body.consentMethod,
          privacy_notice_version: NOTICE_VERSION,
          consented_at: new Date().toISOString(),
          expires_at: expiry.value,
          withdrawn_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .eq("studio_id", access.gallery.studio_id)
        .eq("gallery_id", access.gallery.id)
        .eq("consent_status", "pending")
        .select("id, subject_ref, consent_status, consent_method, privacy_notice_version, consented_at, withdrawn_at, expires_at, evidence_file_name, evidence_mime_type, evidence_size_bytes, created_at")
        .maybeSingle();

      if (error || !data) {
        console.error("Face consent grant failed:", error);
        return jsonResponse({ success: false, error: "Unable to record consent. Refresh and try again." }, 500);
      }
      return jsonResponse({ success: true, consent: data });
    }

    if (body.action === "withdraw_consent") {
      const { data: existing, error: lookupError } = await baseQuery().maybeSingle();
      if (lookupError) {
        console.error("Face consent withdrawal lookup failed:", lookupError);
        return jsonResponse({ success: false, error: "Unable to verify the subject record." }, 500);
      }
      if (!existing) {
        return jsonResponse({ success: false, error: "Subject record not found." }, 404);
      }

      const { data: cleanup, error: withdrawalError } = await admin.rpc(
        "withdraw_face_search_consent",
        {
          p_consent_id: existing.id,
          p_studio_id: access.gallery.studio_id,
          p_gallery_id: access.gallery.id,
        }
      );

      if (withdrawalError) {
        console.error("Face consent withdrawal cleanup failed:", withdrawalError);
        return jsonResponse({ success: false, error: "Unable to withdraw consent and clean up associated face data." }, 500);
      }

      const { data: updated, error: updatedError } = await baseQuery().maybeSingle();
      if (updatedError || !updated || updated.consent_status !== "withdrawn") {
        console.error("Face consent withdrawal verification failed:", updatedError);
        return jsonResponse({ success: false, error: "Consent withdrawal could not be verified." }, 500);
      }

      const safeUpdatedConsent = Object.fromEntries(
        Object.entries(updated).filter(([key]) => key !== "evidence_storage_key")
      );
      return jsonResponse({ success: true, consent: safeUpdatedConsent, cleanup });
    }

    return jsonResponse({ success: false, error: "Unsupported consent action." }, 400);
  } catch (error) {
    console.error("Face consent PATCH failed:", error);
    return jsonResponse({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
