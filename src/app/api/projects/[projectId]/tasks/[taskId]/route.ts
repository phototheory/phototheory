
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import { notifyTaskAssigned } from "@/lib/notifications/task-assignment";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TASK_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
] as const;

const TASK_PRIORITIES = [
  "low",
  "medium",
  "high",
  "urgent",
] as const;

const WRITE_ROLES = ["owner", "admin", "photographer"];
const DELETE_ROLES = ["owner", "admin"];

type RouteContext = {
  params: Promise<{
    projectId: string;
    taskId: string;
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

function jsonSuccess(data: Record<string, unknown>) {
  return NextResponse.json(
    { success: true, ...data },
    {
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
  projectId: string,
  taskId: string
) {
  if (!UUID_REGEX.test(projectId) || !UUID_REGEX.test(taskId)) {
    return {
      error: "Invalid project or task ID.",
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
      .select("id, name")
      .eq("id", projectId)
      .eq("studio_id", studioId)
      .maybeSingle();

  if (projectError || !project) {
    return {
      error: "Project not found.",
      status: 404,
    } as const;
  }

  const { data: task, error: taskError } = await supabase
    .from("studio_tasks")
    .select("*")
    .eq("id", taskId)
    .eq("project_id", projectId)
    .eq("studio_id", studioId)
    .maybeSingle();

  if (taskError || !task) {
    return {
      error: "Task not found.",
      status: 404,
    } as const;
  }

  return {
    supabase,
    user,
    membership,
    project,
    task,
    studioId,
  } as const;
}

// PATCH: Update a project task.
export async function PATCH(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { projectId, taskId } = await params;

    const context = await getAuthorizedContext(
      request,
      projectId,
      taskId
    );

    if ("error" in context) {
      return jsonError(
        context.error ?? "Authorization failed.",
        context.status ?? 400
      );
    }

    const {
      supabase,
      user,
      membership,
      project,
      task,
      studioId,
    } = context;

    if (!WRITE_ROLES.includes(membership.role)) {
      return jsonError(
        "You do not have permission to update tasks.",
        403
      );
    }

    const body = await parsePublicJsonBody(request, 16 * 1024);

    if (!body) {
      return jsonError("Invalid or oversized JSON request body.");
    }

    const updates: Record<string, unknown> = {};

    if ("title" in body) {
      if (typeof body.title !== "string" || !body.title.trim()) {
        return jsonError("Task title cannot be empty.");
      }

      if (body.title.trim().length > 200) {
        return jsonError("Task title cannot exceed 200 characters.");
      }

      updates.title = body.title.trim();
    }

    if ("description" in body) {
      if (
        body.description !== null &&
        typeof body.description !== "string"
      ) {
        return jsonError("Invalid task description.");
      }

      updates.description =
        typeof body.description === "string"
          ? body.description.trim()
          : null;
    }

    if ("task_status" in body) {
      if (
        typeof body.task_status !== "string" ||
        !TASK_STATUSES.includes(
          body.task_status as (typeof TASK_STATUSES)[number]
        )
      ) {
        return jsonError("Invalid task status.");
      }

      updates.task_status = body.task_status;

      updates.completed_at =
        body.task_status === "completed"
          ? task.completed_at ?? new Date().toISOString()
          : null;
    }

    if ("priority" in body) {
      if (
        typeof body.priority !== "string" ||
        !TASK_PRIORITIES.includes(
          body.priority as (typeof TASK_PRIORITIES)[number]
        )
      ) {
        return jsonError("Invalid task priority.");
      }

      updates.priority = body.priority;
    }

    if ("due_at" in body) {
      if (body.due_at === null) {
        updates.due_at = null;
      } else if (isValidDate(body.due_at)) {
        updates.due_at = new Date(body.due_at).toISOString();
      } else {
        return jsonError("Invalid task due date.");
      }
    }

    let newAssigneeId: string | null | undefined;

    if ("assigned_to" in body) {
      if (body.assigned_to === null) {
        newAssigneeId = null;
        updates.assigned_to = null;
      } else if (
        typeof body.assigned_to === "string" &&
        UUID_REGEX.test(body.assigned_to)
      ) {
        newAssigneeId = body.assigned_to;
        updates.assigned_to = body.assigned_to;
      } else {
        return jsonError("Invalid assigned user ID.");
      }
    }

    // Validate a newly selected assignee.
    if (
      typeof newAssigneeId === "string" &&
      newAssigneeId !== task.assigned_to
    ) {
      const { data: assignee, error: assigneeError } =
        await supabase
          .from("studio_members")
          .select("user_id")
          .eq("studio_id", studioId)
          .eq("user_id", newAssigneeId)
          .eq("status", "active")
          .maybeSingle();

      if (assigneeError) {
        console.error(
          "Task reassignment validation error:",
          assigneeError
        );
        return jsonError("Unable to validate task assignee.", 500);
      }

      if (!assignee) {
        return jsonError(
          "The assigned user is not an active member of this studio.",
          400
        );
      }
    }

    if (Object.keys(updates).length === 0) {
      return jsonError("No valid task fields were provided.");
    }

    updates.updated_at = new Date().toISOString();

    const { data: updatedTask, error } = await supabase
      .from("studio_tasks")
      .update(updates)
      .eq("id", taskId)
      .eq("project_id", projectId)
      .eq("studio_id", studioId)
      .select("*")
      .single();

    if (error) {
      console.error("Project task PATCH error:", error);
      return jsonError("Unable to update task.", 500);
    }

    // Notify only when the assignee has actually changed.
    // Do not notify the person who made the assignment.
    if (
      typeof updatedTask.assigned_to === "string" &&
      updatedTask.assigned_to !== task.assigned_to &&
      updatedTask.assigned_to !== user.id
    ) {
      await notifyTaskAssigned({
        studioId,
        recipientId: updatedTask.assigned_to,
        taskId: updatedTask.id,
        taskTitle: updatedTask.title,
        projectId,
        projectName: project.name,
        assignedBy: user.id,
      });
    }

    return jsonSuccess({ task: updatedTask });
  } catch (error) {
    console.error("Project task PATCH exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}

// DELETE: Delete a project task.
export async function DELETE(
  request: NextRequest,
  { params }: RouteContext
) {
  try {
    const { projectId, taskId } = await params;

    const context = await getAuthorizedContext(
      request,
      projectId,
      taskId
    );

    if ("error" in context) {
      return jsonError(
        context.error ?? "Authorization failed.",
        context.status ?? 400
      );
    }

    const { supabase, membership, studioId } = context;

    if (!DELETE_ROLES.includes(membership.role)) {
      return jsonError(
        "Only studio owners and admins can delete tasks.",
        403
      );
    }

    const { error } = await supabase
      .from("studio_tasks")
      .delete()
      .eq("id", taskId)
      .eq("project_id", projectId)
      .eq("studio_id", studioId);

    if (error) {
      console.error("Project task DELETE error:", error);
      return jsonError("Unable to delete task.", 500);
    }

    return jsonSuccess({
      message: "Task deleted successfully.",
    });
  } catch (error) {
    console.error("Project task DELETE exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}
