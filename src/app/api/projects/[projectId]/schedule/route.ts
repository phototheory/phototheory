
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

type RouteContext = {
  params: Promise<{ projectId: string }>;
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

async function getAuthorizedContext(
  request: NextRequest,
  projectId: string
) {
  if (!UUID_REGEX.test(projectId)) {
    return {
      error: "Invalid project ID.",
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

  return {
    supabase,
    user,
    membership,
    project,
    studioId,
  } as const;
}

// GET: List project schedule events.
export async function GET(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { projectId } = await params;

    const context = await getAuthorizedContext(
      request,
      projectId
    );

    if ("error" in context) {
      return jsonError(
        context.error ?? "Authorization failed.",
        context.status ?? 400
      );
    }

    const { supabase, studioId } = context;

    const { data: events, error } = await supabase
      .from("calendar_events")
      .select("*")
      .eq("studio_id", studioId)
      .eq("project_id", projectId)
      .order("start_at", { ascending: true });

    if (error) {
      console.error("Project schedule GET error:", error);
      return jsonError("Unable to fetch project schedule.", 500);
    }

    return jsonSuccess({
      project: context.project,
      events: events ?? [],
      total: events?.length ?? 0,
    });
  } catch (error) {
    console.error("Project schedule GET exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}

// POST: Create a schedule event.
export async function POST(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { projectId } = await params;

    const context = await getAuthorizedContext(
      request,
      projectId
    );

    if ("error" in context) {
      return jsonError(
        context.error ?? "Authorization failed.",
        context.status ?? 400
      );
    }

    const { supabase, user, membership, studioId } = context;

    if (!WRITE_ROLES.includes(membership.role)) {
      return jsonError(
        "You do not have permission to create schedule events.",
        403
      );
    }

    const body = await parsePublicJsonBody(request, 16 * 1024);

    if (!body) {
      return jsonError("Invalid or oversized JSON request body.");
    }

    const title =
      typeof body.title === "string" ? body.title.trim() : "";

    if (!title) {
      return jsonError("Event title is required.");
    }

    if (title.length > 200) {
      return jsonError("Event title cannot exceed 200 characters.");
    }

    const description =
      body.description === undefined || body.description === null
        ? null
        : typeof body.description === "string"
          ? body.description.trim()
          : undefined;

    if (description === undefined) {
      return jsonError("Invalid event description.");
    }

    const eventType =
      body.event_type === undefined ? "other" : body.event_type;

    if (
      typeof eventType !== "string" ||
      !EVENT_TYPES.includes(
        eventType as (typeof EVENT_TYPES)[number]
      )
    ) {
      return jsonError("Invalid event type.");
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
      return jsonError("Invalid event status.");
    }

    if (!isValidDate(body.start_at)) {
      return jsonError("A valid event start date is required.");
    }

    const startAt = new Date(body.start_at).toISOString();

    let endAt: string | null = null;

    if (body.end_at !== undefined && body.end_at !== null) {
      if (!isValidDate(body.end_at)) {
        return jsonError("Invalid event end date.");
      }

      endAt = new Date(body.end_at).toISOString();

      if (new Date(endAt).getTime() < new Date(startAt).getTime()) {
        return jsonError(
          "Event end time cannot be earlier than its start time."
        );
      }
    }

    const allDay =
      body.all_day === undefined ? false : body.all_day;

    if (typeof allDay !== "boolean") {
      return jsonError("Invalid all-day setting.");
    }

    const venueName =
      body.venue_name === undefined || body.venue_name === null
        ? null
        : typeof body.venue_name === "string"
          ? body.venue_name.trim() || null
          : undefined;

    const venueAddress =
      body.venue_address === undefined ||
      body.venue_address === null
        ? null
        : typeof body.venue_address === "string"
          ? body.venue_address.trim() || null
          : undefined;

    if (venueName === undefined || venueAddress === undefined) {
      return jsonError("Invalid venue information.");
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
        return jsonError("Invalid assigned user ID.");
      }

      const { data: assignee, error: assigneeError } = await supabase
        .from("studio_members")
        .select("studio_id, user_id, status")
        .eq("studio_id", studioId)
        .eq("user_id", body.assigned_to)
        .eq("status", "active")
        .maybeSingle();

      if (assigneeError) {
        console.error("Project schedule assignee lookup error:", assigneeError);
        return jsonError("Unable to validate the assigned studio member.", 500);
      }

      if (!isActiveStudioAssignee(assignee, studioId, body.assigned_to)) {
        return jsonError(
          "The assigned user is not an active member of this studio.",
          403
        );
      }

      assignedTo = body.assigned_to;
    }

    let reminderMinutes: number | null = null;

    if (
      body.reminder_minutes !== undefined &&
      body.reminder_minutes !== null
    ) {
      if (
        typeof body.reminder_minutes !== "number" ||
        !Number.isInteger(body.reminder_minutes) ||
        body.reminder_minutes < 0
      ) {
        return jsonError(
          "Reminder minutes must be a non-negative integer."
        );
      }

      reminderMinutes = body.reminder_minutes;
    }

    const payload = {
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
    };

    const { data: event, error } = await supabase
      .from("calendar_events")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      console.error("Project schedule POST error:", error);
      return jsonError("Unable to create schedule event.", 500);
    }

    return jsonSuccess({ event }, 201);
  } catch (error) {
    console.error("Project schedule POST exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}
