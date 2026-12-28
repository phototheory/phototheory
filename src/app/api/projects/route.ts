
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lookupActiveStudioMembership } from "@/lib/auth/studio-membership";
import { paginationRange, parsePaginationPage } from "@/lib/pagination";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import {
  isProjectSortField,
  isValidProjectClientId,
  isValidProjectDate,
  normalizeProjectSearch,
} from "@/lib/projects/query-validation";

const PROJECT_STATUSES = [
  "planning",
  "active",
  "completed",
  "archived",
] as const;

const EVENT_TYPES = [
  "wedding",
  "pre_wedding",
  "engagement",
  "portrait",
  "event",
  "commercial",
  "other",
] as const;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ProjectStatus = (typeof PROJECT_STATUSES)[number];
type EventType = (typeof EVENT_TYPES)[number];

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status }
  );
}

async function getAuthenticatedStudio(
  request: NextRequest,
  requireWriteAccess = false
) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: errorResponse("Authentication required.", 401),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  const studioId = request.nextUrl.searchParams.get("studioId");

  if (!studioId || !UUID_REGEX.test(studioId)) {
    return {
      error: errorResponse("A valid studioId is required.", 400),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  const { membership, error: membershipError } =
    await lookupActiveStudioMembership(supabase, user.id, studioId);

  if (membershipError) {
    console.error("Project studio membership lookup failed:", membershipError);
    return {
      error: errorResponse("Unable to verify studio access.", 500),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  if (!membership) {
    return {
      error: errorResponse("Studio access denied.", 403),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  const allowedWriteRoles = [
    "owner",
    "admin",
    "photographer",
  ];

  if (
    requireWriteAccess &&
    !allowedWriteRoles.includes(membership.role)
  ) {
    return {
      error: errorResponse(
        "You do not have permission to create projects.",
        403
      ),
      supabase: null,
      user: null,
      studioId: null,
    };
  }

  return {
    error: null,
    supabase,
    user,
    studioId,
  };
}

// GET /api/projects?studioId=UUID&status=planning&search=term&sort=created_at
export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedStudio(request);

  if (auth.error) {
    return auth.error;
  }

  const { supabase, studioId } = auth;

  if (!supabase || !studioId) {
    return errorResponse("Unable to access studio.", 500);
  }

  const status = request.nextUrl.searchParams.get("status");
  const clientId = request.nextUrl.searchParams.get("clientId");
  const rawSearch = request.nextUrl.searchParams.get("search") ?? "";
  const search = normalizeProjectSearch(rawSearch);
  const sort = request.nextUrl.searchParams.get("sort") ?? "created_at";
  const direction = request.nextUrl.searchParams.get("direction") ?? "desc";
  const page = parsePaginationPage(
    request.nextUrl.searchParams.get("page")
  );

  if (page === null) {
    return errorResponse("Invalid project page.", 400);
  }

  if (clientId && !isValidProjectClientId(clientId)) {
    return errorResponse("Invalid client ID.", 400);
  }

  if (rawSearch.length > 120) {
    return errorResponse("Project search cannot exceed 120 characters.", 400);
  }

  if (!isProjectSortField(sort)) {
    return errorResponse("Invalid project sort field.", 400);
  }

  if (direction !== "asc" && direction !== "desc") {
    return errorResponse("Invalid project sort direction.", 400);
  }

  if (
    status &&
    !PROJECT_STATUSES.includes(status as ProjectStatus)
  ) {
    return errorResponse("Invalid project status.", 400);
  }

  const pageSize = 100;
  const { from, through } = paginationRange(page, pageSize);
  let query = supabase
    .from("projects")
    .select(`
      id,
      studio_id,
      name,
      client_id,
      client_name,
      client_email,
      event_type,
      event_date,
      status,
      notes,
      created_by,
      created_at,
      updated_at
    `, { count: "exact" })
    .eq("studio_id", studioId)
    .order(sort, {
      ascending: direction === "asc",
      nullsFirst: false,
    })
    .order("id", { ascending: true });

  if (status) {
    query = query.eq("status", status);
  }

  if (clientId) {
    query = query.eq("client_id", clientId);
  }

  if (search) {
    query = query.or(
      `name.ilike.%${search}%,client_name.ilike.%${search}%,client_email.ilike.%${search}%,event_type.ilike.%${search}%`
    );
  }

  const [pageResult, ...statusCountResults] = await Promise.all([
    query.range(from, through),
    ...PROJECT_STATUSES.map((projectStatus) =>
      supabase
        .from("projects")
        .select("id", { count: "exact", head: true })
        .eq("studio_id", studioId)
        .eq("status", projectStatus)
    ),
  ]);

  const { data: rows, error, count } = pageResult;

  if (error) {
    console.error("Projects GET error:", error.message);
    return errorResponse("Unable to load projects.", 500);
  }

  if (statusCountResults.some((result) => result.error)) {
    console.error(
      "Project status count error:",
      statusCountResults.find((result) => result.error)?.error?.message
    );
    return errorResponse("Unable to load project status counts.", 500);
  }

  const statusCounts = Object.fromEntries(
    PROJECT_STATUSES.map((projectStatus, index) => [
      projectStatus,
      statusCountResults[index].count ?? 0,
    ])
  );

  const projects = rows ?? [];
  const hasMore = projects.length > pageSize;

  return NextResponse.json(
    {
      success: true,
      projects: projects.slice(0, pageSize),
      count: count ?? from + Math.min(projects.length, pageSize),
      statusCounts,
      page,
      hasMore,
    },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    }
  );
}

// POST /api/projects?studioId=UUID
export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedStudio(
    request,
    true
  );

  if (auth.error) {
    return auth.error;
  }

  const { supabase, studioId, user } = auth;

  if (!supabase || !studioId || !user) {
    return errorResponse("Unable to access studio.", 500);
  }

  const body = await parsePublicJsonBody(request, 64 * 1024);

  if (!body) {
    return errorResponse("Invalid or oversized JSON request body.", 400);
  }

  const name =
    typeof body.name === "string"
      ? body.name.trim()
      : "";

  const clientId =
    typeof body.client_id === "string" &&
    body.client_id.trim()
      ? body.client_id.trim()
      : null;

  let clientName =
    typeof body.client_name === "string"
      ? body.client_name.trim()
      : "";

  let clientEmail =
    typeof body.client_email === "string"
      ? body.client_email.trim()
      : null;

  const eventType =
    typeof body.event_type === "string"
      ? body.event_type
      : "other";

  const eventDate =
    typeof body.event_date === "string" &&
    body.event_date.trim()
      ? body.event_date.trim()
      : null;

  const status =
    typeof body.status === "string"
      ? body.status
      : "planning";

  const notes =
    typeof body.notes === "string"
      ? body.notes.trim()
      : null;

  if (!name) {
    return errorResponse("Project name is required.", 400);
  }

  if (name.length > 150) {
    return errorResponse(
      "Project name cannot exceed 150 characters.",
      400
    );
  }

  if (!EVENT_TYPES.includes(eventType as EventType)) {
    return errorResponse("Invalid event type.", 400);
  }

  if (!PROJECT_STATUSES.includes(status as ProjectStatus)) {
    return errorResponse("Invalid project status.", 400);
  }

  if (clientId && !UUID_REGEX.test(clientId)) {
    return errorResponse("Invalid client ID.", 400);
  }

  if (clientEmail && clientEmail.length > 320) {
    return errorResponse("Client email is too long.", 400);
  }

  if (eventDate && !isValidProjectDate(eventDate)) {
    return errorResponse(
      "Event date must use YYYY-MM-DD format.",
      400
    );
  }

  if (notes && notes.length > 10000) {
    return errorResponse(
      "Project notes cannot exceed 10,000 characters.",
      400
    );
  }

  // Load canonical client details when a client is selected.
  if (clientId) {
    const { data: client, error: clientError } =
      await supabase
        .from("clients")
        .select("id, full_name, email")
        .eq("id", clientId)
        .eq("studio_id", studioId)
        .maybeSingle();

    if (clientError) {
      console.error(
        "Project client lookup error:",
        clientError.message
      );

      return errorResponse(
        "Unable to validate selected client.",
        500
      );
    }

    if (!client) {
      return errorResponse(
        "Selected client was not found in this studio.",
        400
      );
    }

    clientName = client.full_name;
    clientEmail = client.email;
  }

  if (!clientName) {
    return errorResponse(
      "Client name is required when no client is selected.",
      400
    );
  }

  if (clientName.length > 200) {
    return errorResponse(
      "Client name cannot exceed 200 characters.",
      400
    );
  }

  // Create the project.
  const { data: project, error: insertError } =
    await supabase
      .from("projects")
      .insert({
        studio_id: studioId,
        name,
        client_id: clientId,
        client_name: clientName,
        client_email: clientEmail || null,
        event_type: eventType,
        event_date: eventDate,
        status,
        notes,
        created_by: user.id,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

  if (insertError) {
    console.error(
      "Project creation error:",
      insertError.message
    );

    return errorResponse(
      "Unable to create project. Please check the project details and permissions.",
      500
    );
  }

  // Notify other active studio members.
  // Notification failures must not undo project creation.
  try {
    const { data: members, error: membersError } =
      await supabase
        .from("studio_members")
        .select("user_id")
        .eq("studio_id", studioId)
        .eq("status", "active");

    if (membersError) {
      throw membersError;
    }

    const recipientIds = [
      ...new Set(
        (members ?? [])
          .map((member) => member.user_id)
          .filter(
            (recipientId): recipientId is string =>
              Boolean(recipientId) && recipientId !== user.id
          )
      ),
    ];

    if (recipientIds.length > 0) {
      const admin = createAdminClient();

      const { error: notificationError } = await admin
        .from("studio_notifications")
        .insert(
          recipientIds.map((recipientId) => ({
            studio_id: studioId,
            recipient_id: recipientId,
            notification_type: "project_created",
            title: "New project created",
            message: `${name} was created for ${clientName}.`,
            action_url: `/dashboard/projects/${project.id}`,
            is_read: false,
            metadata: {
              project_id: project.id,
              project_name: name,
              client_name: clientName,
              created_by: user.id,
            },
          }))
        );

      if (notificationError) {
        console.error(
          "Project notification error:",
          notificationError.message
        );
      }
    }
  } catch (notificationError) {
    console.error(
      "Project notification delivery failed:",
      notificationError
    );
  }

  return NextResponse.json(
    {
      success: true,
      message: "Project created successfully.",
      project,
    },
    {
      status: 201,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    }
  );
}
