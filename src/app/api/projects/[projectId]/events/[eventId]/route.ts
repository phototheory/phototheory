
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import { isActiveStudioAssignee } from "@/lib/studios/members";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_TYPES = [
  "photoshoot",
  "wedding",
  "meeting",
  "editing_deadline",
  "album_delivery",
  "client_followup",
  "payment_due",
  "personal",
  "other",
] as const;

const EVENT_STATUSES = [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;

const WRITE_ROLES = ["owner", "admin", "photographer"];
const DELETE_ROLES = ["owner", "admin"];

type RouteContext = {
  params: Promise<{
    projectId: string;
    eventId: string;
  }>;
};

function jsonError(error: string, status = 400) {
  return NextResponse.json(
    { success: false, error },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function jsonSuccess(
  data: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(
    { success: true, ...data },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    !Number.isNaN(Date.parse(value))
  );
}

function optionalText(
  value: unknown,
  maxLength: number
): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;

  const result = value.trim();

  if (result.length > maxLength) return undefined;

  return result || null;
}

async function getAuthorizedContext(
  request: NextRequest,
  projectId: string,
  eventId: string
) {
  if (!UUID_REGEX.test(projectId) || !UUID_REGEX.test(eventId)) {
    return {
      error: "Invalid project or event ID.",
      status: 400,
    } as const;
  }

  const studioId = request.nextUrl.searchParams.get("studioId");

  if (!studioId || !UUID_REGEX.test(studioId)) {
    return {
      error: "A valid studio ID is required.",
      status: 400,
    } as const;
  }

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: "Authentication required.",
      status: 401,
    } as const;
  }

  const { data: membership, error: membershipError } =
    await supabase
      .from("studio_members")
      .select("studio_id, role")
      .eq("studio_id", studioId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

  if (membershipError) {
    console.error("Project studio membership lookup failed:", membershipError);
    return {
      error: "Unable to verify studio membership.",
      status: 500,
    } as const;
  }

  if (!membership) {
    return {
      error: "You do not have access to this studio.",
      status: 403,
    } as const;
  }

  const { data: project, error: projectError } =
    await supabase
      .from("projects")
      .select("id, studio_id, name")
      .eq("id", projectId)
      .eq("studio_id", studioId)
      .maybeSingle();

  if (projectError || !project) {
    return {
      error: "Project not found.",
      status: 404,
    } as const;
  }

  const { data: event, error: eventError } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("id", eventId)
    .eq("project_id", projectId)
    .eq("studio_id", studioId)
    .maybeSingle();

  if (eventError || !event) {
    return {
      error: "Schedule event not found.",
      status: 404,
    } as const;
  }

  return {
    supabase,
    user,
    membership,
    project,
    event,
    studioId,
  } as const;
}

// PATCH: Update a project schedule event.
export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { projectId, eventId } = await params;

    const context = await getAuthorizedContext(
      request,
      projectId,
      eventId
    );

    if ("error" in context) {
      return jsonError(
        context.error ?? "Authorization failed.",
        context.status ?? 400
      );
    }

    const { supabase, membership, event } = context;

    if (!WRITE_ROLES.includes(membership.role)) {
      return jsonError(
        "You do not have permission to update schedule events.",
        403
      );
    }

    const body = await parsePublicJsonBody(request, 16 * 1024);

    if (!body) {
      return jsonError("Invalid or oversized JSON request body.");
    }

    const payload: Record<string, unknown> = {};

    if (body.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim()) {
        return jsonError("Event title is required.");
      }

      if (body.title.trim().length > 200) {
        return jsonError("Event title cannot exceed 200 characters.");
      }

      payload.title = body.title.trim();
    }

    if (body.description !== undefined) {
      const value = optionalText(body.description, 5000);

      if (value === undefined) {
        return jsonError("Invalid event description.");
      }

      payload.description = value;
    }

    if (body.venue_name !== undefined) {
      const value = optionalText(body.venue_name, 200);

      if (value === undefined) {
        return jsonError("Invalid venue name.");
      }

      payload.venue_name = value;
    }

    if (body.venue_address !== undefined) {
      const value = optionalText(body.venue_address, 1000);

      if (value === undefined) {
        return jsonError("Invalid venue address.");
      }

      payload.venue_address = value;
    }

    if (body.event_type !== undefined) {
      if (
        typeof body.event_type !== "string" ||
        !EVENT_TYPES.includes(
          body.event_type as (typeof EVENT_TYPES)[number]
        )
      ) {
        return jsonError("Invalid event type.");
      }

      payload.event_type = body.event_type;
    }

    if (body.event_status !== undefined) {
      if (
        typeof body.event_status !== "string" ||
        !EVENT_STATUSES.includes(
          body.event_status as (typeof EVENT_STATUSES)[number]
        )
      ) {
        return jsonError("Invalid event status.");
      }

      payload.event_status = body.event_status;
    }

    if (body.start_at !== undefined) {
      if (!isValidDate(body.start_at)) {
        return jsonError("Invalid event start date.");
      }

      payload.start_at = new Date(body.start_at).toISOString();
    }

    if (body.end_at !== undefined) {
      if (body.end_at === null) {
        payload.end_at = null;
      } else if (isValidDate(body.end_at)) {
        payload.end_at = new Date(body.end_at).toISOString();
      } else {
        return jsonError("Invalid event end date.");
      }
    }

    if (body.all_day !== undefined) {
      if (typeof body.all_day !== "boolean") {
        return jsonError("Invalid all-day setting.");
      }

      payload.all_day = body.all_day;
    }

    if (body.assigned_to !== undefined) {
      if (body.assigned_to === null || body.assigned_to === "") {
        payload.assigned_to = null;
      } else if (
        typeof body.assigned_to === "string" &&
        UUID_REGEX.test(body.assigned_to)
      ) {
        const { data: assignee, error: assigneeError } = await supabase
          .from("studio_members")
          .select("studio_id, user_id, status")
          .eq("studio_id", context.studioId)
          .eq("user_id", body.assigned_to)
          .eq("status", "active")
          .maybeSingle();

        if (assigneeError) {
          console.error("Project event assignee lookup error:", assigneeError);
          return jsonError("Unable to validate the assigned studio member.", 500);
        }

        if (!isActiveStudioAssignee(assignee, context.studioId, body.assigned_to)) {
          return jsonError(
            "The assigned user is not an active member of this studio.",
            403
          );
        }

        payload.assigned_to = body.assigned_to;
      } else {
        return jsonError("Invalid assigned user ID.");
      }
    }

    if (body.reminder_minutes !== undefined) {
      if (body.reminder_minutes === null) {
        payload.reminder_minutes = null;
      } else if (
        typeof body.reminder_minutes === "number" &&
        Number.isInteger(body.reminder_minutes) &&
        body.reminder_minutes >= 0
      ) {
        payload.reminder_minutes = body.reminder_minutes;
      } else {
        return jsonError(
          "Reminder minutes must be a non-negative integer."
        );
      }
    }

    const finalStart = (payload.start_at ?? event.start_at) as string;
    const finalEnd = (
      payload.end_at !== undefined
        ? payload.end_at
        : event.end_at
    ) as string | null;

    if (
      finalEnd !== null &&
      new Date(finalEnd).getTime() < new Date(finalStart).getTime()
    ) {
      return jsonError(
        "Event end time cannot be earlier than its start time."
      );
    }

    if (Object.keys(payload).length === 0) {
      return jsonError("No valid event changes were provided.");
    }

    payload.updated_at = new Date().toISOString();

    const { data: updatedEvent, error } = await supabase
      .from("calendar_events")
      .update(payload)
      .eq("id", event.id)
      .eq("project_id", projectId)
      .eq("studio_id", context.studioId)
      .select("*")
      .single();

    if (error) {
      console.error("Project event PATCH error:", error);
      return jsonError("Unable to update schedule event.", 500);
    }

    return jsonSuccess({ event: updatedEvent });
  } catch (error) {
    console.error("Project event PATCH exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}

// DELETE: Delete a project schedule event.
export async function DELETE(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { projectId, eventId } = await params;

    const context = await getAuthorizedContext(
      request,
      projectId,
      eventId
    );

    if ("error" in context) {
      return jsonError(
        context.error ?? "Authorization failed.",
        context.status ?? 400
      );
    }

    const { supabase, membership, event } = context;

    if (!DELETE_ROLES.includes(membership.role)) {
      return jsonError(
        "Only studio owners and admins can delete schedule events.",
        403
      );
    }

    const { error } = await supabase
      .from("calendar_events")
      .delete()
      .eq("id", event.id)
      .eq("project_id", projectId)
      .eq("studio_id", context.studioId);

    if (error) {
      console.error("Project event DELETE error:", error);
      return jsonError("Unable to delete schedule event.", 500);
    }

    return jsonSuccess({
      message: "Schedule event deleted successfully.",
    });
  } catch (error) {
    console.error("Project event DELETE exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}
