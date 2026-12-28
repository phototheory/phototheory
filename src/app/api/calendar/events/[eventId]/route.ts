
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { notifyCalendarEventAssigned } from "@/lib/notifications/calendar-event-assignment";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

const MAX_BODY_BYTES = 16 * 1024;
const MAX_REMINDER_MINUTES = 525600;

type RouteContext = {
  params: Promise<{ eventId: string }>;
};

type JsonBodyResult =
  | { success: true; body: Record<string, unknown> }
  | { success: false; error: string };

async function readJsonBody(
  request: NextRequest
): Promise<JsonBodyResult> {
  const contentType = request.headers.get("content-type") ?? "";

  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      success: false,
      error: "Content-Type must be application/json.",
    };
  }

  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    const length = Number(contentLength);

    if (!Number.isSafeInteger(length) || length < 0) {
      return {
        success: false,
        error: "Invalid request content length.",
      };
    }

    if (length > MAX_BODY_BYTES) {
      return {
        success: false,
        error: "Request body is too large.",
      };
    }
  }

  if (!request.body) {
    return {
      success: false,
      error: "Request body is required.",
    };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();

        return {
          success: false,
          error: "Request body is too large.",
        };
      }

      chunks.push(value);
    }
  } catch {
    return {
      success: false,
      error: "Unable to read request body.",
    };
  } finally {
    reader.releaseLock();
  }

  try {
    const combined = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(combined);

    const parsed: unknown = JSON.parse(text);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return {
        success: false,
        error: "Invalid JSON request body.",
      };
    }

    return {
      success: true,
      body: parsed as Record<string, unknown>,
    };
  } catch {
    return {
      success: false,
      error: "Invalid JSON request body.",
    };
  }
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

function errorResponse(error: string, status = 400) {
  return jsonResponse(
    { success: false, error },
    status
  );
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const trimmed = value.trim();

  if (!trimmed || trimmed.length > 64) return false;

  return !Number.isNaN(Date.parse(trimmed));
}

function optionalText(
  value: unknown,
  max: number
): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();

  if (trimmed.length > max) return undefined;

  return trimmed || null;
}

async function getContext(
  request: NextRequest,
  eventId: string
) {
  if (!UUID_REGEX.test(eventId)) {
    return {
      error: "Invalid event ID.",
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

  const {
    data: membership,
    error: membershipError,
  } = await supabase
    .from("studio_members")
    .select("role")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (membershipError) {
    console.error(
      "Calendar event membership lookup failed:",
      membershipError
    );

    return {
      error: "Unable to verify studio access.",
      status: 500,
    } as const;
  }

  if (!membership) {
    return {
      error: "You do not have access to this studio.",
      status: 403,
    } as const;
  }

  const {
    data: event,
    error: eventError,
  } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("id", eventId)
    .eq("studio_id", studioId)
    .maybeSingle();

  if (eventError) {
    console.error(
      "Calendar event lookup failed:",
      eventError
    );

    return {
      error: "Unable to load calendar event.",
      status: 500,
    } as const;
  }

  if (!event) {
    return {
      error: "Calendar event not found.",
      status: 404,
    } as const;
  }

  return {
    supabase,
    membership,
    event,
    studioId,
    user,
  } as const;
}

export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { eventId } = await params;
    const context = await getContext(request, eventId);

    if (context.error) {
      return errorResponse(
        context.error,
        context.status
      );
    }

    const { supabase, membership, event, studioId, user } = context;

    if (!WRITE_ROLES.includes(membership.role)) {
      return errorResponse(
        "You cannot update calendar events.",
        403
      );
    }

    const parsedBody = await readJsonBody(request);

    if (!parsedBody.success) {
      return errorResponse(parsedBody.error, 400);
    }

    const body = parsedBody.body;
    const payload: Record<string, unknown> = {};

    if (body.title !== undefined) {
      if (
        typeof body.title !== "string" ||
        !body.title.trim() ||
        body.title.trim().length > 200
      ) {
        return errorResponse(
          "Enter a valid event title of up to 200 characters."
        );
      }

      payload.title = body.title.trim();
    }

    if (body.description !== undefined) {
      const value = optionalText(body.description, 5000);

      if (value === undefined) {
        return errorResponse("Invalid description.");
      }

      payload.description = value;
    }

    if (body.venue_name !== undefined) {
      const value = optionalText(body.venue_name, 200);

      if (value === undefined) {
        return errorResponse("Invalid venue name.");
      }

      payload.venue_name = value;
    }

    if (body.venue_address !== undefined) {
      const value = optionalText(body.venue_address, 1000);

      if (value === undefined) {
        return errorResponse("Invalid venue address.");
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
        return errorResponse("Invalid event type.");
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
        return errorResponse("Invalid event status.");
      }

      payload.event_status = body.event_status;
    }

    if (body.start_at !== undefined) {
      if (!validDate(body.start_at)) {
        return errorResponse("Invalid event start date.");
      }

      payload.start_at = new Date(body.start_at).toISOString();
    }

    if (body.end_at !== undefined) {
      if (body.end_at === null || body.end_at === "") {
        payload.end_at = null;
      } else if (validDate(body.end_at)) {
        payload.end_at = new Date(body.end_at).toISOString();
      } else {
        return errorResponse("Invalid event end date.");
      }
    }

    if (body.all_day !== undefined) {
      if (typeof body.all_day !== "boolean") {
        return errorResponse("Invalid all-day setting.");
      }

      payload.all_day = body.all_day;
    }

    if (body.project_id !== undefined) {
      if (body.project_id === null || body.project_id === "") {
        payload.project_id = null;
      } else if (
        typeof body.project_id === "string" &&
        UUID_REGEX.test(body.project_id)
      ) {
        const {
          data: project,
          error: projectError,
        } = await supabase
          .from("projects")
          .select("id")
          .eq("id", body.project_id)
          .eq("studio_id", studioId)
          .maybeSingle();

        if (projectError) {
          console.error(
            "Calendar event project lookup failed:",
            projectError
          );

          return errorResponse(
            "Unable to verify the selected project.",
            500
          );
        }

        if (!project) {
          return errorResponse(
            "The selected project was not found.",
            404
          );
        }

        payload.project_id = project.id;
      } else {
        return errorResponse("Invalid project ID.");
      }
    }

    if (body.assigned_to !== undefined) {
      if (body.assigned_to === null || body.assigned_to === "") {
        payload.assigned_to = null;
      } else if (
        typeof body.assigned_to === "string" &&
        UUID_REGEX.test(body.assigned_to)
      ) {
        const {
          data: assignee,
          error: assigneeError,
        } = await supabase
          .from("studio_members")
          .select("user_id")
          .eq("studio_id", studioId)
          .eq("user_id", body.assigned_to)
          .eq("status", "active")
          .maybeSingle();

        if (assigneeError) {
          console.error(
            "Calendar event assignee lookup failed:",
            assigneeError
          );

          return errorResponse(
            "Unable to verify the assigned member.",
            500
          );
        }

        if (!assignee) {
          return errorResponse(
            "The assigned user is not an active studio member."
          );
        }

        payload.assigned_to = assignee.user_id;
      } else {
        return errorResponse("Invalid assigned user ID.");
      }
    }

    if (body.reminder_minutes !== undefined) {
      if (body.reminder_minutes === null) {
        payload.reminder_minutes = null;
      } else if (
        typeof body.reminder_minutes === "number" &&
        Number.isSafeInteger(body.reminder_minutes) &&
        body.reminder_minutes >= 0 &&
        body.reminder_minutes <= MAX_REMINDER_MINUTES
      ) {
        payload.reminder_minutes = body.reminder_minutes;
      } else {
        return errorResponse(
          "Reminder minutes must be between 0 and 525600."
        );
      }
    }

    const finalStart =
      payload.start_at !== undefined
        ? (payload.start_at as string)
        : event.start_at;

    const finalEnd =
      payload.end_at !== undefined
        ? (payload.end_at as string | null)
        : (event.end_at as string | null);

    if (
      finalEnd &&
      new Date(finalEnd).getTime() <
        new Date(finalStart).getTime()
    ) {
      return errorResponse(
        "End time cannot be earlier than start time."
      );
    }

    if (Object.keys(payload).length === 0) {
      return errorResponse(
        "No event changes were provided."
      );
    }

    payload.updated_at = new Date().toISOString();

    const {
      data: updatedEvent,
      error,
    } = await supabase
      .from("calendar_events")
      .update(payload)
      .eq("id", eventId)
      .eq("studio_id", studioId)
      .select("*")
      .single();

    if (error || !updatedEvent) {
      console.error(
        "Calendar event update failed:",
        error
      );

      return errorResponse(
        "Unable to update calendar event.",
        500
      );
    }

    const previousAssignee = event.assigned_to ?? null;
    const newAssignee = updatedEvent.assigned_to ?? null;

    if (
      newAssignee &&
      newAssignee !== previousAssignee &&
      newAssignee !== user.id
    ) {
      try {
        await notifyCalendarEventAssigned({
          studioId,
          recipientId: newAssignee,
          eventId: updatedEvent.id,
          eventTitle: updatedEvent.title,
          eventType: updatedEvent.event_type,
          assignedBy: user.id,
        });
      } catch (notificationError) {
        console.error(
          "Calendar assignment notification failed:",
          notificationError
        );
      }
    }

    return jsonResponse({
      success: true,
      event: updatedEvent,
    });
  } catch (error) {
    console.error(
      "Calendar event PATCH exception:",
      error
    );

    return errorResponse(
      "An unexpected error occurred.",
      500
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { eventId } = await params;
    const context = await getContext(request, eventId);

    if (context.error) {
      return errorResponse(
        context.error,
        context.status
      );
    }

    const { supabase, membership, event, studioId } = context;

    if (!DELETE_ROLES.includes(membership.role)) {
      return errorResponse(
        "Only studio owners and admins can delete calendar events.",
        403
      );
    }

    const { error } = await supabase
      .from("calendar_events")
      .delete()
      .eq("id", event.id)
      .eq("studio_id", studioId);

    if (error) {
      console.error(
        "Calendar event deletion failed:",
        error
      );

      return errorResponse(
        "Unable to delete calendar event.",
        500
      );
    }

    return jsonResponse({
      success: true,
      message: "Calendar event deleted.",
    });
  } catch (error) {
    console.error(
      "Calendar event DELETE exception:",
      error
    );

    return errorResponse(
      "An unexpected error occurred.",
      500
    );
  }
}
