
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

const MAX_BODY_BYTES = 16 * 1024;
const MAX_REMINDER_MINUTES = 525600;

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

export async function POST(request: NextRequest) {
  try {
    const parsedBody = await readJsonBody(request);

    if (!parsedBody.success) {
      return errorResponse(parsedBody.error, 400);
    }

    const body = parsedBody.body;
    const studioId = body.studio_id;

    if (
      typeof studioId !== "string" ||
      !UUID_REGEX.test(studioId)
    ) {
      return errorResponse(
        "A valid studio ID is required.",
        400
      );
    }

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse(
        "Authentication required.",
        401
      );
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

      return errorResponse(
        "Unable to verify studio access.",
        500
      );
    }

    if (!membership) {
      return errorResponse(
        "You do not have access to this studio.",
        403
      );
    }

    if (!WRITE_ROLES.includes(membership.role)) {
      return errorResponse(
        "You cannot create calendar events.",
        403
      );
    }

    const title =
      typeof body.title === "string"
        ? body.title.trim()
        : "";

    if (!title || title.length > 200) {
      return errorResponse(
        "Enter an event title of up to 200 characters."
      );
    }

    if (!validDate(body.start_at)) {
      return errorResponse(
        "A valid event start date is required."
      );
    }

    const startAt = new Date(body.start_at).toISOString();

    let endAt: string | null = null;

    if (
      body.end_at !== undefined &&
      body.end_at !== null &&
      body.end_at !== ""
    ) {
      if (!validDate(body.end_at)) {
        return errorResponse("Invalid event end date.");
      }

      endAt = new Date(body.end_at).toISOString();

      if (
        new Date(endAt).getTime() <
        new Date(startAt).getTime()
      ) {
        return errorResponse(
          "End time cannot be earlier than start time."
        );
      }
    }

    const description = optionalText(body.description, 5000);
    const venueName = optionalText(body.venue_name, 200);
    const venueAddress = optionalText(body.venue_address, 1000);

    if (
      description === undefined ||
      venueName === undefined ||
      venueAddress === undefined
    ) {
      return errorResponse(
        "One or more text fields are invalid."
      );
    }

    const eventType =
      body.event_type === undefined
        ? "other"
        : body.event_type;

    if (
      typeof eventType !== "string" ||
      !EVENT_TYPES.includes(
        eventType as (typeof EVENT_TYPES)[number]
      )
    ) {
      return errorResponse("Invalid event type.");
    }

    const eventStatus =
      body.event_status === undefined
        ? "scheduled"
        : body.event_status;

    if (
      typeof eventStatus !== "string" ||
      !EVENT_STATUSES.includes(
        eventStatus as (typeof EVENT_STATUSES)[number]
      )
    ) {
      return errorResponse("Invalid event status.");
    }

    const allDay =
      body.all_day === undefined
        ? false
        : body.all_day;

    if (typeof allDay !== "boolean") {
      return errorResponse(
        "Invalid all-day setting."
      );
    }

    let projectId: string | null = null;

    if (
      body.project_id !== undefined &&
      body.project_id !== null &&
      body.project_id !== ""
    ) {
      if (
        typeof body.project_id !== "string" ||
        !UUID_REGEX.test(body.project_id)
      ) {
        return errorResponse("Invalid project ID.");
      }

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

      projectId = project.id;
    }

    let assignedTo: string | null = null;

    if (
      body.assigned_to !== undefined &&
      body.assigned_to !== null &&
      body.assigned_to !== ""
    ) {
      if (
        typeof body.assigned_to !== "string" ||
        !UUID_REGEX.test(body.assigned_to)
      ) {
        return errorResponse(
          "Invalid assigned user ID."
        );
      }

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
          "The assigned user is not an active studio member.",
          400
        );
      }

      assignedTo = assignee.user_id;
    }

    let reminderMinutes: number | null = null;

    if (
      body.reminder_minutes !== undefined &&
      body.reminder_minutes !== null
    ) {
      if (
        typeof body.reminder_minutes !== "number" ||
        !Number.isSafeInteger(body.reminder_minutes) ||
        body.reminder_minutes < 0 ||
        body.reminder_minutes > MAX_REMINDER_MINUTES
      ) {
        return errorResponse(
          "Reminder minutes must be between 0 and 525600."
        );
      }

      reminderMinutes = body.reminder_minutes;
    }

    const { data: event, error } = await supabase
      .from("calendar_events")
      .insert({
        studio_id: studioId,
        project_id: projectId,
        title,
        description,
        event_type: eventType,
        event_status: eventStatus,
        start_at: startAt,
        end_at: endAt,
        all_day: allDay,
        venue_name: venueName,
        venue_address: venueAddress,
        assigned_to: assignedTo,
        reminder_minutes: reminderMinutes,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error || !event) {
      console.error(
        "Calendar event creation failed:",
        error
      );

      return errorResponse(
        "Unable to create calendar event.",
        500
      );
    }

    if (assignedTo && assignedTo !== user.id) {
      try {
        await notifyCalendarEventAssigned({
          studioId,
          recipientId: assignedTo,
          eventId: event.id,
          eventTitle: event.title,
          eventType: event.event_type,
          assignedBy: user.id,
        });
      } catch (notificationError) {
        console.error(
          "Calendar assignment notification failed:",
          notificationError
        );
      }
    }

    return jsonResponse(
      {
        success: true,
        event,
      },
      201
    );
  } catch (error) {
    console.error(
      "Calendar event POST exception:",
      error
    );

    return errorResponse(
      "An unexpected error occurred.",
      500
    );
  }
}
