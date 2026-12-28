
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePublicJsonBody } from "@/lib/public-gallery/request-validation";
import { notifyTaskAssigned } from "@/lib/notifications/task-assignment";
import { paginationRange, parsePaginationPage } from "@/lib/pagination";
import {
  isTaskQueryDeadline,
  isTaskQueryPriority,
  isTaskQueryStatus,
  normalizeTaskSearch,
} from "@/lib/projects/task-query-validation";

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

function jsonSuccess(data: Record<string, unknown>, status = 200) {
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

// GET: List filtered tasks belonging to a project.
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

    const page = parsePaginationPage(
      request.nextUrl.searchParams.get("page")
    );
    if (page === null) {
      return jsonError("Invalid task page.", 400);
    }

    const rawSearch = request.nextUrl.searchParams.get("search") ?? "";
    if (rawSearch.length > 140) {
      return jsonError("Task search cannot exceed 140 characters.", 400);
    }
    const search = normalizeTaskSearch(rawSearch);
    const status = request.nextUrl.searchParams.get("status") ?? "all";
    const priority = request.nextUrl.searchParams.get("priority") ?? "all";
    const deadline = request.nextUrl.searchParams.get("deadline") ?? "all";

    if (status !== "all" && !isTaskQueryStatus(status)) {
      return jsonError("Invalid task status filter.", 400);
    }
    if (priority !== "all" && !isTaskQueryPriority(priority)) {
      return jsonError("Invalid task priority filter.", 400);
    }
    if (!isTaskQueryDeadline(deadline)) {
      return jsonError("Invalid task deadline filter.", 400);
    }

    const pageSize = 100;
    const { from, through } = paginationRange(page, pageSize);
    const now = new Date();
    const nowISO = now.toISOString();
    const dueSoonISO = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

    let query = supabase
      .from("studio_tasks")
      .select("*", { count: "exact" })
      .eq("studio_id", studioId)
      .eq("project_id", projectId)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true });

    if (status !== "all") query = query.eq("task_status", status);
    if (priority !== "all") query = query.eq("priority", priority);
    if (search) query = query.ilike("title", `%${search}%`);

    if (deadline === "overdue") {
      query = query
        .in("task_status", ["pending", "in_progress"])
        .lt("due_at", nowISO);
    } else if (deadline === "due_soon") {
      query = query
        .in("task_status", ["pending", "in_progress"])
        .gte("due_at", nowISO)
        .lte("due_at", dueSoonISO);
    } else if (deadline === "no_due_date") {
      query = query.is("due_at", null);
    }

    const [pageResult, totalResult, completedResult, cancelledResult, overdueResult] =
      await Promise.all([
        query.range(from, through),
        supabase
          .from("studio_tasks")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studioId)
          .eq("project_id", projectId),
        supabase
          .from("studio_tasks")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studioId)
          .eq("project_id", projectId)
          .eq("task_status", "completed"),
        supabase
          .from("studio_tasks")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studioId)
          .eq("project_id", projectId)
          .eq("task_status", "cancelled"),
        supabase
          .from("studio_tasks")
          .select("id", { count: "exact", head: true })
          .eq("studio_id", studioId)
          .eq("project_id", projectId)
          .in("task_status", ["pending", "in_progress"])
          .lt("due_at", nowISO),
      ]);

    const { data: tasks, error, count } = pageResult;

    if (error) {
      console.error("Project tasks GET error:", error);
      return jsonError("Unable to fetch project tasks.", 500);
    }

    const summaryErrors = [
      totalResult.error,
      completedResult.error,
      cancelledResult.error,
      overdueResult.error,
    ];
    if (summaryErrors.some(Boolean)) {
      console.error(
        "Project task summary error:",
        summaryErrors.find(Boolean)?.message
      );
      return jsonError("Unable to load task summary.", 500);
    }

    const pageTasks = tasks ?? [];
    return jsonSuccess({
      project: context.project,
      tasks: pageTasks.slice(0, pageSize),
      total: count ?? from + Math.min(pageTasks.length, pageSize),
      summary: {
        total: totalResult.count ?? 0,
        completed: completedResult.count ?? 0,
        cancelled: cancelledResult.count ?? 0,
        overdue: overdueResult.count ?? 0,
      },
      page,
      hasMore: pageTasks.length > pageSize,
    });
  } catch (error) {
    console.error("Project tasks GET exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}

// POST: Create a task for a project.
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

    const { supabase, user, membership, studioId, project } =
      context;

    if (!WRITE_ROLES.includes(membership.role)) {
      return jsonError(
        "You do not have permission to create tasks.",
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
      return jsonError("Task title is required.");
    }

    if (title.length > 200) {
      return jsonError("Task title cannot exceed 200 characters.");
    }

    const description =
      body.description === undefined || body.description === null
        ? null
        : typeof body.description === "string"
          ? body.description.trim()
          : undefined;

    if (description === undefined) {
      return jsonError("Invalid task description.");
    }

    const taskStatus =
      body.task_status === undefined
        ? "pending"
        : body.task_status;

    if (
      typeof taskStatus !== "string" ||
      !TASK_STATUSES.includes(
        taskStatus as (typeof TASK_STATUSES)[number]
      )
    ) {
      return jsonError("Invalid task status.");
    }

    const priority =
      body.priority === undefined ? "medium" : body.priority;

    if (
      typeof priority !== "string" ||
      !TASK_PRIORITIES.includes(
        priority as (typeof TASK_PRIORITIES)[number]
      )
    ) {
      return jsonError("Invalid task priority.");
    }

    let dueAt: string | null = null;

    if (body.due_at !== undefined && body.due_at !== null) {
      if (!isValidDate(body.due_at)) {
        return jsonError("Invalid task due date.");
      }

      dueAt = new Date(body.due_at).toISOString();
    }

    let assignedTo: string | null = null;

    if (body.assigned_to !== undefined && body.assigned_to !== null) {
      if (
        typeof body.assigned_to !== "string" ||
        !UUID_REGEX.test(body.assigned_to)
      ) {
        return jsonError("Invalid assigned user ID.");
      }

      assignedTo = body.assigned_to;
    }

    // Verify that the assignee belongs to this active studio.
    if (assignedTo) {
      const { data: assignee, error: assigneeError } =
        await supabase
          .from("studio_members")
          .select("user_id")
          .eq("studio_id", studioId)
          .eq("user_id", assignedTo)
          .eq("status", "active")
          .maybeSingle();

      if (assigneeError) {
        console.error(
          "Task assignee validation error:",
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

    const completedAt =
      taskStatus === "completed"
        ? new Date().toISOString()
        : null;

    const payload = {
      studio_id: studioId,
      project_id: projectId,
      title,
      description,
      task_status: taskStatus,
      priority,
      assigned_to: assignedTo,
      due_at: dueAt,
      completed_at: completedAt,
      created_by: user.id,
    };

    const { data: task, error } = await supabase
      .from("studio_tasks")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      console.error("Project task POST error:", error);
      return jsonError("Unable to create task.", 500);
    }

    // Notify the assignee, except when the creator assigned it to themselves.
    if (assignedTo && assignedTo !== user.id) {
      await notifyTaskAssigned({
        studioId,
        recipientId: assignedTo,
        taskId: task.id,
        taskTitle: task.title,
        projectId,
        projectName: project.name,
        assignedBy: user.id,
      });
    }

    return jsonSuccess({ task }, 201);
  } catch (error) {
    console.error("Project task POST exception:", error);
    return jsonError("An unexpected error occurred.", 500);
  }
}
