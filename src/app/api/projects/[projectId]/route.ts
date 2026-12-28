
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_PROJECT_PATCH_BODY_BYTES = 64 * 1024;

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

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function jsonSuccess(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(
    { success: true, ...data },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

async function getAuthorizedContext(
  request: NextRequest,
  projectId: string
) {
  if (!UUID_REGEX.test(projectId)) {
    return {
      error: jsonError("Invalid project ID.", 400),
      supabase: null,
      user: null,
      studioId: null,
      role: null,
    };
  }

  const studioId = request.nextUrl.searchParams.get("studioId");

  if (!studioId || !UUID_REGEX.test(studioId)) {
    return {
      error: jsonError("A valid studioId is required.", 400),
      supabase: null,
      user: null,
      studioId: null,
      role: null,
    };
  }

  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      error: jsonError("Unauthorized.", 401),
      supabase: null,
      user: null,
      studioId: null,
      role: null,
    };
  }

  const { data: membership, error: membershipError } =
    await supabase
      .from("studio_members")
      .select("role")
      .eq("studio_id", studioId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

  if (membershipError) {
    console.error("Project membership lookup failed:", membershipError);

    return {
      error: jsonError("Unable to verify studio membership.", 500),
      supabase: null,
      user: null,
      studioId: null,
      role: null,
    };
  }

  if (!membership) {
    return {
      error: jsonError("You are not an active member of this studio.", 403),
      supabase: null,
      user: null,
      studioId: null,
      role: null,
    };
  }

  return {
    error: null,
    supabase,
    user,
    studioId,
    role: membership.role as string,
  };
}

// GET /api/projects/[projectId]?studioId=UUID
export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { projectId } = await context.params;

    const auth = await getAuthorizedContext(request, projectId);

    if (auth.error) return auth.error;

    const { data: project, error } = await auth.supabase!
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .eq("studio_id", auth.studioId!)
      .maybeSingle();

    if (error) {
      console.error("Project fetch failed:", error);
      return jsonError("Unable to retrieve project.", 500);
    }

    if (!project) {
      return jsonError("Project not found.", 404);
    }

    return jsonSuccess({ project });
  } catch (error) {
    console.error("GET project error:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}

// PATCH /api/projects/[projectId]?studioId=UUID
export async function PATCH(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { projectId } = await context.params;

    const auth = await getAuthorizedContext(request, projectId);

    if (auth.error) return auth.error;

    if (!["owner", "admin", "photographer"].includes(auth.role!)) {
      return jsonError("You do not have permission to update projects.", 403);
    }

    const input = await parsePublicJsonBody(
      request,
      MAX_PROJECT_PATCH_BODY_BYTES
    );

    if (!input) {
      return jsonError("Invalid or oversized JSON request body.", 400);
    }

    const allowedFields = [
      "name",
      "client_name",
      "client_email",
      "client_id",
      "event_type",
      "event_date",
      "status",
      "notes",
    ];

    const unknownFields = Object.keys(input).filter(
      (key) => !allowedFields.includes(key)
    );

    if (unknownFields.length > 0) {
      return jsonError(
        `Unsupported fields: ${unknownFields.join(", ")}`,
        400
      );
    }

    if (Object.keys(input).length === 0) {
      return jsonError("No project fields provided.", 400);
    }

    const updates: Record<string, string | null> = {
      updated_at: new Date().toISOString(),
    };

    if ("name" in input) {
      if (
        typeof input.name !== "string" ||
        !input.name.trim() ||
        input.name.trim().length > 150
      ) {
        return jsonError("Project name must be between 1 and 150 characters.", 400);
      }

      updates.name = input.name.trim();
    }

    if ("client_name" in input) {
      if (
        input.client_name !== null &&
        (typeof input.client_name !== "string" ||
          input.client_name.length > 150)
      ) {
        return jsonError("Invalid client name.", 400);
      }

      updates.client_name =
        typeof input.client_name === "string"
          ? input.client_name.trim() || null
          : null;
    }

    if ("client_email" in input) {
      if (
        input.client_email !== null &&
        (typeof input.client_email !== "string" ||
          input.client_email.length > 254)
      ) {
        return jsonError("Invalid client email.", 400);
      }

      updates.client_email =
        typeof input.client_email === "string"
          ? input.client_email.trim() || null
          : null;
    }

    if ("event_type" in input) {
      if (
        typeof input.event_type !== "string" ||
        !EVENT_TYPES.includes(
          input.event_type as (typeof EVENT_TYPES)[number]
        )
      ) {
        return jsonError("Invalid event type.", 400);
      }

      updates.event_type = input.event_type;
    }

    if ("status" in input) {
      if (
        typeof input.status !== "string" ||
        !PROJECT_STATUSES.includes(
          input.status as (typeof PROJECT_STATUSES)[number]
        )
      ) {
        return jsonError("Invalid project status.", 400);
      }

      updates.status = input.status;
    }

    if ("event_date" in input) {
      if (input.event_date === null || input.event_date === "") {
        updates.event_date = null;
      } else if (
        typeof input.event_date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(input.event_date) &&
        !Number.isNaN(Date.parse(`${input.event_date}T00:00:00.000Z`)) &&
        new Date(`${input.event_date}T00:00:00.000Z`)
          .toISOString()
          .startsWith(input.event_date)
      ) {
        updates.event_date = input.event_date;
      } else {
        return jsonError("Invalid event date. Use YYYY-MM-DD.", 400);
      }
    }

    if ("notes" in input) {
      if (
        input.notes !== null &&
        (typeof input.notes !== "string" || input.notes.length > 10000)
      ) {
        return jsonError("Notes must not exceed 10,000 characters.", 400);
      }

      updates.notes =
        typeof input.notes === "string"
          ? input.notes.trim() || null
          : null;
    }

    if ("client_id" in input) {
      if (input.client_id === null || input.client_id === "") {
        updates.client_id = null;
      } else if (
        typeof input.client_id === "string" &&
        UUID_REGEX.test(input.client_id)
      ) {
        const { data: client, error: clientError } = await auth.supabase!
          .from("clients")
          .select("id, full_name, email")
          .eq("id", input.client_id)
          .eq("studio_id", auth.studioId!)
          .maybeSingle();

        if (clientError) {
          console.error("Project client lookup failed:", clientError);
          return jsonError("Unable to verify selected client.", 500);
        }

        if (!client) {
          return jsonError("Selected client was not found in this studio.", 400);
        }

        updates.client_id = client.id;
        updates.client_name = client.full_name;
        updates.client_email = client.email;
      } else {
        return jsonError("Invalid client ID.", 400);
      }
    }

    const { data: project, error } = await auth.supabase!
      .from("projects")
      .update(updates)
      .eq("id", projectId)
      .eq("studio_id", auth.studioId!)
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("Project update failed:", error);
      return jsonError("Unable to update project.", 500);
    }

    if (!project) {
      return jsonError("Project not found or update not permitted.", 404);
    }

    return jsonSuccess({
      message: "Project updated successfully.",
      project,
    });
  } catch (error) {
    console.error("PATCH project error:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}

// DELETE /api/projects/[projectId]?studioId=UUID
export async function DELETE(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { projectId } = await context.params;

    const auth = await getAuthorizedContext(request, projectId);

    if (auth.error) return auth.error;

    if (!["owner", "admin"].includes(auth.role!)) {
      return jsonError("Only studio owners and admins can delete projects.", 403);
    }

    const { data: deletedProject, error } = await auth.supabase!
      .from("projects")
      .delete()
      .eq("id", projectId)
      .eq("studio_id", auth.studioId!)
      .select("id")
      .maybeSingle();

    if (error) {
      console.error("Project deletion failed:", error);
      return jsonError("Unable to delete project.", 500);
    }

    if (!deletedProject) {
      return jsonError("Project not found or deletion not permitted.", 404);
    }

    return jsonSuccess({
      message: "Project deleted successfully.",
      projectId: deletedProject.id,
    });
  } catch (error) {
    console.error("DELETE project error:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}
