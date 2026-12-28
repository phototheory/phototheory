
import "server-only";

import { createHash } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export type GalleryActivityType =
  | "gallery_view"
  | "photo_view"
  | "favorite_added"
  | "favorite_removed"
  | "comment_added"
  | "comment_deleted"
  | "photo_download"
  | "gallery_download"
  | "selection_download";

type RecordGalleryActivityInput = {
  studioId: string;
  galleryId: string;
  shareId?: string | null;
  photoId?: string | null;
  activityType: GalleryActivityType;
  visitorId?: string | null;
  visitorName?: string | null;
  metadata?: Record<string, unknown>;
};

const VIEW_DEDUPE_WINDOW_SECONDS = 10 * 60;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

let lastCleanupAt = 0;
let cleanupInProgress: Promise<void> | null = null;

function createDedupeKey(input: RecordGalleryActivityInput) {
  const bucket = Math.floor(
    Date.now() / (VIEW_DEDUPE_WINDOW_SECONDS * 1000)
  );

  const value = [
    input.shareId,
    input.visitorId,
    input.activityType,
    input.activityType === "photo_view"
      ? input.photoId
      : null,
    bucket,
  ].join(":");

  return createHash("sha256")
    .update(value)
    .digest("hex");
}

async function cleanupExpiredDedupRecords() {
  const now = Date.now();

  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return;
  }

  if (cleanupInProgress) {
    return cleanupInProgress;
  }

  cleanupInProgress = (async () => {
    try {
      const admin = createAdminClient();

      const { error } = await admin.rpc(
        "cleanup_gallery_activity_dedup"
      );

      if (error) {
        console.error(
          "Gallery activity dedup cleanup failed:",
          error
        );
        return;
      }

      lastCleanupAt = Date.now();
    } catch (error) {
      console.error(
        "Gallery activity dedup cleanup error:",
        error
      );
    } finally {
      cleanupInProgress = null;
    }
  })();

  return cleanupInProgress;
}

export async function recordGalleryActivity(
  input: RecordGalleryActivityInput
): Promise<boolean> {
  try {
    const admin = createAdminClient();

    const isViewEvent =
      input.activityType === "gallery_view" ||
      input.activityType === "photo_view";

    const canDeduplicate =
      isViewEvent &&
      Boolean(input.shareId) &&
      Boolean(input.visitorId) &&
      (
        input.activityType !== "photo_view" ||
        Boolean(input.photoId)
      );

    const dedupeKey = canDeduplicate
      ? createDedupeKey(input)
      : null;

    const expiresAt = dedupeKey
      ? new Date(
          Date.now() + VIEW_DEDUPE_WINDOW_SECONDS * 1000
        ).toISOString()
      : null;

    // Best-effort cleanup. It does not block activity recording.
    void cleanupExpiredDedupRecords();

    const { data, error } = await admin.rpc(
      "record_gallery_activity_atomic",
      {
        p_studio_id: input.studioId,
        p_gallery_id: input.galleryId,
        p_share_id: input.shareId ?? null,
        p_photo_id: input.photoId ?? null,
        p_activity_type: input.activityType,
        p_visitor_id: input.visitorId ?? null,
        p_visitor_name: input.visitorName ?? null,
        p_metadata: input.metadata ?? {},
        p_dedupe_key: dedupeKey,
        p_expires_at: expiresAt,
      }
    );

    if (error) {
      console.error(
        "Gallery activity recording failed:",
        error
      );
      return false;
    }

    return data === true;
  } catch (error) {
    console.error(
      "Gallery activity recording error:",
      error
    );

    return false;
  }
}
