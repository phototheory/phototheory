
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type ClientCreatedNotificationInput = {
  studioId: string;
  clientId: string;
  clientName: string;
  createdBy: string;
};

export async function notifyClientCreated({
  studioId,
  clientId,
  clientName,
  createdBy,
}: ClientCreatedNotificationInput) {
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
        "Client notification member lookup error:",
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
      notification_type: "client_created",
      title: "New client added",
      message: `${clientName} was added as a new client.`,
      action_url: `/dashboard/clients/${clientId}`,
      is_read: false,
      metadata: {
        client_id: clientId,
        client_name: clientName,
        created_by: createdBy,
      },
    }));

    const { error } = await admin
      .from("studio_notifications")
      .insert(notifications);

    if (error) {
      console.error(
        "Client creation notification error:",
        error.message
      );
    }
  } catch (error) {
    console.error(
      "Client creation notification failed:",
      error
    );
  }
}
