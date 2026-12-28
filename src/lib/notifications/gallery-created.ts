import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type GalleryCreatedNotificationInput = {
  studioId: string;
  galleryId: string;
  galleryTitle: string;
  projectId: string;
  projectName: string;
  createdBy: string;
};

export async function notifyGalleryCreated({
  studioId,
  galleryId,
  galleryTitle,
  projectId,
  projectName,
  createdBy,
}: GalleryCreatedNotificationInput) {
  try {
    const admin = createAdminClient();

    const { data: members, error: membersError } = await admin
      .from("studio_members")
      .select("user_id")
      .eq("studio_id", studioId)
      .eq("status", "active")
      .neq("user_id", createdBy);

    if (membersError) {
      console.error(
        "Gallery notification member lookup error:",
        membersError.message
      );
      return;
    }

    if (!members || members.length === 0) {
      return;
    }

    const notifications = members.map((member) => ({
      studio_id: studioId,
      recipient_id: member.user_id,
      notification_type: "gallery_created",
      title: "New gallery created",
      message: `${galleryTitle} was created in ${projectName}.`,
      action_url: `/dashboard/galleries/${galleryId}`,
      is_read: false,
      metadata: {
        gallery_id: galleryId,
        gallery_title: galleryTitle,
        project_id: projectId,
        project_name: projectName,
        created_by: createdBy,
      },
    }));

    const { error } = await admin
      .from("studio_notifications")
      .insert(notifications);

    if (error) {
      console.error(
        "Gallery creation notification error:",
        error.message
      );
    }
  } catch (error) {
    console.error(
      "Gallery creation notification failed:",
      error
    );
  }
}