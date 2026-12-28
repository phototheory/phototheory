
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type TaskAssignmentNotificationInput = {
  studioId: string;
  recipientId: string;
  taskId: string;
  taskTitle: string;
  projectId: string;
  projectName: string;
  assignedBy: string;
};

export async function notifyTaskAssigned({
  studioId,
  recipientId,
  taskId,
  taskTitle,
  projectId,
  projectName,
  assignedBy,
}: TaskAssignmentNotificationInput) {
  try {
    const admin = createAdminClient();

    const { error } = await admin
      .from("studio_notifications")
      .insert({
        studio_id: studioId,
        recipient_id: recipientId,
        notification_type: "task_assigned",
        title: "New task assigned to you",
        message: `You have been assigned "${taskTitle}" in ${projectName}.`,
        action_url: `/dashboard/projects/${projectId}`,
        is_read: false,
        metadata: {
          task_id: taskId,
          task_title: taskTitle,
          project_id: projectId,
          project_name: projectName,
          assigned_by: assignedBy,
        },
      });

    if (error) {
      console.error(
        "Task assignment notification error:",
        error.message
      );
    }
  } catch (error) {
    console.error(
      "Task assignment notification failed:",
      error
    );
  }
}
