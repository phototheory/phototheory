import { NextRequest, NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = ["owner", "admin", "photographer"] as const;

function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" },
  });
}

function isValidPhotoStorageKey(key: unknown, studioId: string, galleryId: string): key is string {
  if (typeof key !== "string" || key.length > 512) return false;
  const prefix = `${studioId}/${galleryId}/`;
  if (!key.startsWith(prefix)) return false;
  const filename = key.slice(prefix.length);
  return filename.length > 0
    && filename.length <= 255
    && filename !== "."
    && filename !== ".."
    && !filename.includes("/")
    && !filename.includes("\\")
    && !filename.includes("..")
    && !/[\u0000-\u001F\u007F]/.test(filename);
}

export async function GET(request: NextRequest, context: { params: Promise<{ galleryId: string }> }) {
  try {
    const { galleryId } = await context.params;
    if (!UUID_REGEX.test(galleryId)) return respond({ success: false, error: "Invalid gallery ID." }, 400);

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return respond({ success: false, error: "Authentication required." }, 401);

    const { data: gallery, error: galleryError } = await supabase
      .from("galleries")
      .select("id, studio_id, status")
      .eq("id", galleryId)
      .maybeSingle();
    if (galleryError) {
      console.error("Face job gallery lookup failed:", galleryError);
      return respond({ success: false, error: "Unable to verify gallery access." }, 500);
    }
    if (!gallery) return respond({ success: false, error: "Gallery not found." }, 404);

    const { membership, error: membershipError } = await lookupActiveStudioMembership(supabase, user.id, gallery.studio_id);
    if (membershipError) {
      console.error("Face job membership lookup failed:", membershipError);
      return respond({ success: false, error: "Unable to verify studio access." }, 500);
    }
    if (!membership) return respond({ success: false, error: "Gallery not found." }, 404);
    if (!ROLES.includes(membership.role as (typeof ROLES)[number])) {
      return respond({ success: false, error: "You are not authorized to view face-processing jobs." }, 403);
    }

    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "30");
    const limit = Number.isInteger(limitParam) ? Math.min(100, Math.max(1, limitParam)) : 30;
    const admin = createAdminClient();

    const { data: jobs, error: jobsError } = await admin
      .from("face_search_jobs")
      .select("id, photo_id, consent_id, job_type, status, attempts, max_attempts, error_code, scheduled_at, started_at, completed_at, created_at, updated_at")
      .eq("studio_id", gallery.studio_id)
      .eq("gallery_id", gallery.id)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (jobsError) {
      console.error("Face job listing failed:", jobsError);
      return respond({ success: false, error: "Unable to load face-processing jobs." }, 500);
    }

    const { data: groupRows, error: groupsError } = await admin
      .from("face_groups")
      .select("id, consent_id, group_label, representative_photo_id, face_count, group_status, confidence_score, review_status, reviewed_at, created_at, updated_at")
      .eq("studio_id", gallery.studio_id)
      .eq("gallery_id", gallery.id)
      .order("created_at", { ascending: true })
      .limit(200);

    if (groupsError) {
      console.error("Face group listing failed:", groupsError);
      return respond({ success: false, error: "Unable to load face groups." }, 500);
    }

    // Fail closed for expired or withdrawn consent. A group is never returned
    // unless its exact consent record is still granted and unexpired.
    const consentIds = [...new Set((groupRows ?? []).map((group) => group.consent_id).filter(Boolean))] as string[];
    let activeConsentIds = new Set<string>();
    const activeSubjectRefByConsentId = new Map<string, string>();
    if (consentIds.length) {
      const { data: consentRows, error: consentError } = await admin
        .from("face_search_consents")
        .select("id, subject_ref, consent_status, expires_at")
        .eq("studio_id", gallery.studio_id)
        .eq("gallery_id", gallery.id)
        .in("id", consentIds);

      if (consentError) {
        console.error("Face group consent verification failed:", consentError);
        return respond({ success: false, error: "Unable to verify face-group consent." }, 500);
      }

      const now = Date.now();
      const activeConsents = (consentRows ?? []).filter((consent) =>
        consent.consent_status === "granted"
        && (!consent.expires_at || new Date(consent.expires_at).getTime() > now)
      );
      activeConsentIds = new Set(activeConsents.map((consent) => consent.id));
      for (const consent of activeConsents) {
        activeSubjectRefByConsentId.set(consent.id, consent.subject_ref);
      }
    }

    const visibleGroups = (groupRows ?? []).filter((group) => activeConsentIds.has(group.consent_id));
    const groupIds = visibleGroups.map((group) => group.id);
    const membersByGroup = new Map<string, Array<Record<string, unknown>>>();

    if (groupIds.length) {
      const { data: memberRows, error: membersError } = await admin
        .from("face_group_members")
        .select("id, group_id, embedding_id")
        .eq("studio_id", gallery.studio_id)
        .eq("gallery_id", gallery.id)
        .in("group_id", groupIds)
        .limit(1000);

      if (membersError) {
        console.error("Face group member listing failed:", membersError);
        return respond({ success: false, error: "Unable to load face-group photos." }, 500);
      }

      const embeddingIds = [...new Set((memberRows ?? []).map((member) => member.embedding_id))];
      if (embeddingIds.length) {
        const { data: embeddingRows, error: embeddingsError } = await admin
          .from("face_embeddings")
          .select("id, photo_id, face_region, quality_score")
          .eq("studio_id", gallery.studio_id)
          .eq("gallery_id", gallery.id)
          .in("id", embeddingIds);

        if (embeddingsError) {
          console.error("Face group embedding lookup failed:", embeddingsError);
          return respond({ success: false, error: "Unable to load face-group details." }, 500);
        }

        const embeddingById = new Map((embeddingRows ?? []).map((embedding) => [embedding.id, embedding]));
        const photoIds = [...new Set((embeddingRows ?? []).map((embedding) => embedding.photo_id))];
        const { data: photoRows, error: photosError } = photoIds.length
          ? await admin.from("photos")
              .select("id, file_name, thumbnail_key, preview_key")
              .eq("studio_id", gallery.studio_id)
              .eq("gallery_id", gallery.id)
              .in("id", photoIds)
          : { data: [], error: null };

        if (photosError) {
          console.error("Face group photo lookup failed:", photosError);
          return respond({ success: false, error: "Unable to load face-group photos." }, 500);
        }

        const photoById = new Map((photoRows ?? []).map((photo) => [photo.id, photo]));
        const signedUrlByPhotoId = new Map<string, string | null>();

        await Promise.all((photoRows ?? []).map(async (photo) => {
          const useThumbnail = !!photo.thumbnail_key;
          const key = useThumbnail ? photo.thumbnail_key : photo.preview_key;
          const bucket = useThumbnail ? "photo-thumbnails" : "photo-previews";
          if (!key || !isValidPhotoStorageKey(key, gallery.studio_id, gallery.id)) {
            signedUrlByPhotoId.set(photo.id, null);
            return;
          }

          const { data, error } = await admin.storage.from(bucket).createSignedUrl(key, 15 * 60);
          if (error) {
            console.error("Face group thumbnail signing failed:", photo.id, error);
            signedUrlByPhotoId.set(photo.id, null);
            return;
          }
          signedUrlByPhotoId.set(photo.id, data?.signedUrl ?? null);
        }));

        for (const member of memberRows ?? []) {
          const embedding = embeddingById.get(member.embedding_id);
          if (!embedding) continue;
          const photo = photoById.get(embedding.photo_id);
          const entry = {
            id: member.id,
            photoId: embedding.photo_id,
            fileName: photo?.file_name ?? "Gallery photo",
            faceRegion: embedding.face_region,
            qualityScore: embedding.quality_score,
            thumbnailUrl: signedUrlByPhotoId.get(embedding.photo_id) ?? null,
          };
          const groupMembers = membersByGroup.get(member.group_id) ?? [];
          groupMembers.push(entry);
          membersByGroup.set(member.group_id, groupMembers);
        }
      }
    }

    const safeJobs = (jobs ?? []).map((job) => ({
      ...job,
      error_message: job.status === "failed"
        ? "Processing failed. Please check the provider configuration or retry."
        : job.status === "cancelled"
          ? "Processing was cancelled because consent is no longer active."
          : null,
    }));

    const safeGroups = visibleGroups.map((group) => ({
      id: group.id,
      subject_ref: activeSubjectRefByConsentId.get(group.consent_id) ?? "",
      group_label: group.group_label,
      representative_photo_id: group.representative_photo_id,
      face_count: group.face_count,
      group_status: group.group_status,
      confidence_score: group.confidence_score,
      review_status: group.review_status,
      reviewed_at: group.reviewed_at,
      created_at: group.created_at,
      updated_at: group.updated_at,
      members: membersByGroup.get(group.id) ?? [],
    }));

    return respond({ success: true, jobs: safeJobs, groups: safeGroups });
  } catch (error) {
    console.error("Face job GET failed:", error);
    return respond({ success: false, error: "An unexpected server error occurred." }, 500);
  }
}
