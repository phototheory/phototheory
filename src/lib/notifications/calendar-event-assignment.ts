
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type CalendarEventAssignmentInput = {
  studioId: string;
  recipientId: string;
  eventId: string;
  eventTitle: string;
  eventType: string;
  assignedBy: string;
};

export async function notifyCalendarEventAssigned({
  studioId,
  recipientId,
  eventId,
  eventTitle,
  eventType,
  assignedBy,
}: CalendarEventAssignmentInput) {
  try {
    const admin = createAdminClient();

    const { error } = await admin
      .from("studio_notifications")
      .insert({
        studio_id: studioId,
        recipient_id: recipientId,
        notification_type: "calendar_event_assigned",
        title: "New calendar event assigned to you",
        message: `You have been assigned "${eventTitle}" (${eventType.replaceAll("_", " ")}).`,
        action_url: "/dashboard/calendar",
        is_read: false,
        metadata: {
          event_id: eventId,
          event_title: eventTitle,
          event_type: eventType,
          assigned_by: assignedBy,
        },
      });

    if (error) {
      console.error(
        "Calendar event assignment notification error:",
        error.message
      );
    }
  } catch (error) {
    console.error(
      "Calendar event assignment notification failed:",
      error
    );
  }
}
