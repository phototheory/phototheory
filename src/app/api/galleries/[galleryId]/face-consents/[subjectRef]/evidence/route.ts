import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";

import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { readMultipartFormData } from "@/lib/supabase/storage";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_EVIDENCE_BYTES + 64 * 1024;
const ALLOWED_ROLES = ["owner", "admin", "photographer"] as const;

type RouteContext = {
  params: Promise<{ galleryId: string; subjectRef: string }>;
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
}

async function authorize(galleryId: string, allowArchived: boolean) {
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
    console.error("Consent evidence gallery lookup failed:", galleryError);
    return { error: jsonResponse({ success: false, error: "Unable to verify gallery access." }, 500) };
  }
  if (!gallery) {
    return { error: jsonResponse({ success: false, error: "Gallery not found." }, 404) };
  }
  if (!allowArchived && gallery.status === "archived") {
    return { error: jsonResponse({ success: false, error: "Archived galleries cannot change consent evidence." }, 409) };
  }

  const { membership, error: membershipError } = await lookupActiveStudioMembership(
    supabase,
    user.id,
    gallery.studio_id
  );
  if (membershipError) {
    console.error("Consent evidence membership lookup failed:", membershipError);
    return { error: jsonResponse({ success: false, error: "Unable to verify studio access." }, 500) };
  }
  if (!membership) {
    return { error: jsonResponse({ success: false, error: "Gallery not found." }, 404) };
  }
  if (!ALLOWED_ROLES.includes(membership.role as (typeof ALLOWED_ROLES)[number])) {
    return { error: jsonResponse({ success: false, error: "You are not authorized to manage consent evidence." }, 403) };
  }

  return { gallery };
}

function safeFileName(value: string, extension: string) {
  const cleaned = value
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim();
  const baseName = (cleaned.replace(/\.[^.]*$/, "") || "consent-evidence").slice(0, 170);
  return `${baseName}.${extension}`;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { galleryId, subjectRef } = await context.params;
    if (!UUID_REGEX.test(subjectRef)) {
      return jsonResponse({ success: false, error: "Invalid subject reference." }, 400);
    }

    const access = await authorize(galleryId, false);
    if ("error" in access) return access.error;

    const parsed = await readMultipartFormData(request, MAX_REQUEST_BYTES);
    if (!parsed.ok) {
      const status = parsed.reason === "too_large" ? 413 : 400;
      return jsonResponse({
        success: false,
        error: parsed.reason === "too_large"
          ? "Consent evidence must be 10 MB or smaller."
          : "A valid multipart file upload is required.",
      }, status);
    }

    const files = parsed.formData.getAll("file");
    const file = files[0];
    if (files.length !== 1 || !(file instanceof File)) {
      return jsonResponse({ success: false, error: "Upload exactly one consent evidence file." }, 400);
    }
    if (file.size < 1 || file.size > MAX_EVIDENCE_BYTES) {
      return jsonResponse({ success: false, error: "Consent evidence must be between 1 byte and 10 MB." }, 413);
    }

    const extensionByMime: Record<string, string> = {
      "application/pdf": "pdf",
      "image/jpeg": "jpg",
      "image/png": "png",
    };
    const extension = extensionByMime[file.type];
    if (!extension) {
      return jsonResponse({ success: false, error: "Only PDF, JPEG, and PNG consent evidence is accepted." }, 415);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (file.type === "application/pdf") {
      if (buffer.length < 5 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
        return jsonResponse({ success: false, error: "The uploaded file is not a valid PDF document." }, 415);
      }
    } else {
      try {
        const metadata = await sharp(buffer, { limitInputPixels: 40_000_000, failOn: "error" }).metadata();
        const expectedFormat = file.type === "image/jpeg" ? "jpeg" : "png";
        if (metadata.format !== expectedFormat) {
          return jsonResponse({ success: false, error: "The image content does not match its declared file type." }, 415);
        }
      } catch {
        return jsonResponse({ success: false, error: "The uploaded image could not be validated." }, 415);
      }
    }

    const admin = createAdminClient();
    const { data: consent, error: consentError } = await admin
      .from("face_search_consents")
      .select("id, consent_status, evidence_storage_key")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", access.gallery.id)
      .eq("subject_ref", subjectRef)
      .maybeSingle();

    if (consentError) {
      console.error("Consent evidence subject lookup failed:", consentError);
      return jsonResponse({ success: false, error: "Unable to verify the subject record." }, 500);
    }
    if (!consent) return jsonResponse({ success: false, error: "Subject record not found." }, 404);
    if (consent.consent_status !== "pending") {
      return jsonResponse({ success: false, error: "Evidence can only be added to a pending consent record." }, 409);
    }
    if (consent.evidence_storage_key) {
      return jsonResponse({ success: false, error: "Evidence is already attached to this subject record. Create a new record if the document is incorrect." }, 409);
    }

    const storageKey = `${access.gallery.studio_id}/${access.gallery.id}/${subjectRef}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage
      .from("private-documents")
      .upload(storageKey, buffer, {
        contentType: file.type,
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadError) {
      console.error("Consent evidence storage upload failed:", uploadError);
      return jsonResponse({ success: false, error: "Unable to store the private consent evidence." }, 500);
    }

    const fileName = safeFileName(file.name, extension);
    const { data: updated, error: updateError } = await admin
      .from("face_search_consents")
      .update({
        evidence_storage_key: storageKey,
        evidence_file_name: fileName,
        evidence_mime_type: file.type,
        evidence_size_bytes: buffer.byteLength,
        updated_at: new Date().toISOString(),
      })
      .eq("id", consent.id)
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", access.gallery.id)
      .eq("consent_status", "pending")
      .is("evidence_storage_key", null)
      .select("id, subject_ref, evidence_file_name, evidence_mime_type, evidence_size_bytes")
      .maybeSingle();

    if (updateError || !updated) {
      await admin.storage.from("private-documents").remove([storageKey]);
      console.error("Consent evidence metadata update failed:", updateError);
      return jsonResponse({ success: false, error: "Unable to attach consent evidence. Refresh and try again." }, 409);
    }

    return jsonResponse({ success: true, evidence: updated }, 201);
  } catch (error) {
    console.error("Consent evidence upload failed:", error);
    return jsonResponse({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { galleryId, subjectRef } = await context.params;
    if (!UUID_REGEX.test(subjectRef)) {
      return jsonResponse({ success: false, error: "Invalid subject reference." }, 400);
    }

    const access = await authorize(galleryId, true);
    if ("error" in access) return access.error;

    const admin = createAdminClient();
    const { data: consent, error } = await admin
      .from("face_search_consents")
      .select("evidence_storage_key, evidence_file_name")
      .eq("studio_id", access.gallery.studio_id)
      .eq("gallery_id", access.gallery.id)
      .eq("subject_ref", subjectRef)
      .maybeSingle();

    if (error) {
      console.error("Consent evidence lookup failed:", error);
      return jsonResponse({ success: false, error: "Unable to retrieve consent evidence." }, 500);
    }
    if (!consent?.evidence_storage_key || !consent.evidence_file_name) {
      return jsonResponse({ success: false, error: "No consent evidence is attached." }, 404);
    }

    const expectedPrefix = `${access.gallery.studio_id}/${access.gallery.id}/${subjectRef}/`;
    if (!consent.evidence_storage_key.startsWith(expectedPrefix)) {
      console.error("Consent evidence storage path failed scope validation.");
      return jsonResponse({ success: false, error: "Consent evidence is unavailable." }, 404);
    }

    const { data, error: signingError } = await admin.storage
      .from("private-documents")
      .createSignedUrl(consent.evidence_storage_key, 60, { download: consent.evidence_file_name });

    if (signingError || !data?.signedUrl) {
      console.error("Consent evidence signing failed:", signingError);
      return jsonResponse({ success: false, error: "Unable to open consent evidence." }, 500);
    }

    return NextResponse.redirect(data.signedUrl, {
      status: 302,
      headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
    });
  } catch (error) {
    console.error("Consent evidence download failed:", error);
    return jsonResponse({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
