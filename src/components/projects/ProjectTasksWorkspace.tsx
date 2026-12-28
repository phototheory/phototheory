
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { canManageStudioAssignments } from "@/lib/studios/members";
import {
  isTaskOverdue,
  type TaskDeadlineFilter,
} from "@/lib/projects/task-deadlines";

type TaskStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "cancelled";

type TaskPriority = "low" | "medium" | "high" | "urgent";

type Task = {
  id: string;
  studio_id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  task_status: TaskStatus;
  priority: TaskPriority;
  assigned_to: string | null;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
};

type TaskPage = {
  tasks: Task[];
  total: number;
  summary: TaskSummary;
  page: number;
  hasMore: boolean;
};

export type TaskSummary = {
  total: number;
  completed: number;
  cancelled: number;
  overdue: number;
};

type StudioMember = {
  userId: string;
  role: string;
  fullName: string | null;
};

type Props = {
  studioId: string;
  projectId: string;
  role: string;
  onSummaryChange: (summary: TaskSummary) => void;
};

const STATUSES: TaskStatus[] = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
];

const PRIORITIES: TaskPriority[] = [
  "low",
  "medium",
  "high",
  "urgent",
];

const STATUS_STYLES: Record<TaskStatus, string> = {
  pending: "bg-stone-100 text-stone-600",
  in_progress: "bg-blue-50 text-blue-700",
  completed: "bg-[#34483B]/10 text-[#34483B]",
  cancelled: "bg-red-50 text-red-600",
};

const PRIORITY_STYLES: Record<TaskPriority, string> = {
  low: "text-stone-500",
  medium: "text-blue-700",
  high: "text-orange-700",
  urgent: "text-red-700",
};

const EMPTY_FORM = {
  title: "",
  description: "",
  priority: "medium" as TaskPriority,
  task_status: "pending" as TaskStatus,
  due_at: "",
  assigned_to: "",
};

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) =>
    letter.toUpperCase()
  );
}

function formatDueDate(value: string | null) {
  if (!value) return "No due date";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function toDateTimeLocal(value: string | null) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const localDate = new Date(
    date.getTime() - date.getTimezoneOffset() * 60000
  );

  return localDate.toISOString().slice(0, 16);
}

async function fetchTaskPage(
  endpoint: string,
  page = 0,
  filters: {
    search: string;
    status: string;
    priority: string;
    deadline: TaskDeadlineFilter;
  } = { search: "", status: "all", priority: "all", deadline: "all" }
): Promise<TaskPage> {
  const params = new URLSearchParams({ page: String(page) });
  if (filters.search.trim()) params.set("search", filters.search.trim());
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.priority !== "all") params.set("priority", filters.priority);
  if (filters.deadline !== "all") params.set("deadline", filters.deadline);

  const response = await fetch(`${endpoint}&${params.toString()}`, { cache: "no-store" });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.error || "Unable to load tasks.");
  }

  const tasks = Array.isArray(data.tasks) ? data.tasks as Task[] : [];
  return {
    tasks,
    total: Number.isSafeInteger(data.total) ? data.total as number : tasks.length,
    summary: {
      total: Number.isSafeInteger(data.summary?.total) ? data.summary.total : tasks.length,
      completed: Number.isSafeInteger(data.summary?.completed) ? data.summary.completed : tasks.filter((task) => task.task_status === "completed").length,
      cancelled: Number.isSafeInteger(data.summary?.cancelled) ? data.summary.cancelled : tasks.filter((task) => task.task_status === "cancelled").length,
      overdue: Number.isSafeInteger(data.summary?.overdue) ? data.summary.overdue : tasks.filter((task) => isTaskOverdue(task.due_at, task.task_status)).length,
    },
    page: Number.isSafeInteger(data.page) ? data.page as number : page,
    hasMore: data.hasMore === true,
  };
}

export default function ProjectTasksWorkspace({
  studioId,
  projectId,
  role,
  onSummaryChange,
}: Props) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [totalTaskCount, setTotalTaskCount] = useState(0);
  const [taskSummary, setTaskSummary] = useState<TaskSummary>({
    total: 0,
    completed: 0,
    cancelled: 0,
    overdue: 0,
  });
  const [taskPage, setTaskPage] = useState(0);
  const [tasksHaveMore, setTasksHaveMore] = useState(false);
  const [loadingMoreTasks, setLoadingMoreTasks] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [error, setError] = useState("");
  const [membersError, setMembersError] = useState("");
  const [notice, setNotice] = useState("");
  const [members, setMembers] = useState<StudioMember[]>([]);
  const [membersStudioId, setMembersStudioId] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const [form, setForm] = useState(EMPTY_FORM);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [deadlineFilter, setDeadlineFilter] = useState<TaskDeadlineFilter>("all");

  const canEdit = canManageStudioAssignments(role);
  const canDelete = ["owner", "admin"].includes(role);

  const apiUrl = `/api/projects/${projectId}/tasks?studioId=${encodeURIComponent(studioId)}`;
  const membersUrl = `/api/studios/${encodeURIComponent(studioId)}/members`;

  const activeFilters = {
    search,
    status: statusFilter,
    priority: priorityFilter,
    deadline: deadlineFilter,
  };

  const fetchWorkspaceData = useCallback(async () => {
    const [taskResponse, membersResponse] = await Promise.all([
      fetchTaskPage(apiUrl, 0, activeFilters),
      canEdit
        ? fetch(membersUrl, { cache: "no-store" })
        : Promise.resolve(null),
    ]);

    const membersData = membersResponse
      ? await membersResponse.json().catch(() => null)
      : null;
    const membersAvailable =
      !canEdit ||
      (membersResponse?.ok &&
        membersData?.success &&
        Array.isArray(membersData.members));

    return {
      ...taskResponse,
      members:
        membersData && Array.isArray(membersData.members)
          ? (membersData.members as StudioMember[])
          : [],
      membersError: membersAvailable
        ? ""
        : membersData?.error || "Studio member names are unavailable.",
    };
  }, [apiUrl, canEdit, deadlineFilter, membersUrl, priorityFilter, search, statusFilter]);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const data = await fetchWorkspaceData();
      setTasks(data.tasks);
      setTotalTaskCount(data.total);
      setTaskSummary(data.summary);
      onSummaryChange(data.summary);
      setTaskPage(data.page);
      setTasksHaveMore(data.hasMore);
      setMembers(data.members);
      setMembersStudioId(studioId);
      setMembersError(data.membersError);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load tasks."
      );
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspaceData, onSummaryChange, studioId]);

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      setLoading(true);
      setError("");
      try {
        const data = await fetchWorkspaceData();
        if (!active) return;
        setTasks(data.tasks);
        setTotalTaskCount(data.total);
        setTaskSummary(data.summary);
        onSummaryChange(data.summary);
        setTaskPage(data.page);
        setTasksHaveMore(data.hasMore);
        setMembers(data.members);
        setMembersStudioId(studioId);
        setMembersError(data.membersError);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Unable to load tasks."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitialData();
    return () => {
      active = false;
    };
  }, [fetchWorkspaceData, onSummaryChange, studioId]);

  const loadMoreTasks = useCallback(async () => {
    if (!tasksHaveMore || loadingMoreTasks) return;

    setLoadingMoreTasks(true);
    setError("");
    try {
      const result = await fetchTaskPage(apiUrl, taskPage + 1, activeFilters);
      setTasks((current) => [...current, ...result.tasks]);
      setTotalTaskCount(result.total);
      setTaskSummary(result.summary);
      onSummaryChange(result.summary);
      setTaskPage(result.page);
      setTasksHaveMore(result.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more tasks.");
    } finally {
      setLoadingMoreTasks(false);
    }
  }, [activeFilters, apiUrl, loadingMoreTasks, onSummaryChange, taskPage, tasksHaveMore]);

  const visibleMembers = useMemo(
    () => (membersStudioId === studioId ? members : []),
    [members, membersStudioId, studioId]
  );
  const visibleMembersError = membersStudioId === studioId ? membersError : "";

  const membersById = useMemo(
    () => new Map(visibleMembers.map((member) => [member.userId, member])),
    [visibleMembers]
  );

  const filteredTasks = tasks;
  const completedCount = taskSummary.completed;
  const overdueCount = taskSummary.overdue;

  const openCreateForm = () => {
    setEditingTask(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const openEditForm = (task: Task) => {
    setEditingTask(task);
    setForm({
      title: task.title,
      description: task.description || "",
      priority: task.priority,
      task_status: task.task_status,
      due_at: toDateTimeLocal(task.due_at),
      assigned_to: task.assigned_to || "",
    });
    setShowForm(true);
    setError("");
    setNotice("");
  };

  const saveTask = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!canEdit || saving) return;

    if (!form.title.trim()) {
      setError("Task title is required.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        priority: form.priority,
        task_status: form.task_status,
        due_at: form.due_at
          ? new Date(form.due_at).toISOString()
          : null,
        assigned_to: form.assigned_to.trim() || null,
      };

      const response = await fetch(
        editingTask
          ? `/api/projects/${projectId}/tasks/${editingTask.id}?studioId=${encodeURIComponent(studioId)}`
          : apiUrl,
        {
          method: editingTask ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to save task.");
      }

      setShowForm(false);
      setEditingTask(null);
      setForm(EMPTY_FORM);

      await loadTasks();

      setNotice(
        editingTask
          ? "Task updated successfully."
          : "Task created successfully."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save task."
      );
    } finally {
      setSaving(false);
    }
  };

  const updateTaskField = async (
    task: Task,
    field: "task_status" | "priority",
    value: TaskStatus | TaskPriority
  ) => {
    if (!canEdit || updatingId) return;

    setUpdatingId(task.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}/tasks/${task.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            [field]: value,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to update task.");
      }

      setTasks((current) =>
        current.map((item) =>
          item.id === task.id ? data.task : item
        )
      );

      setNotice("Task updated.");
      await loadTasks();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update task."
      );
    } finally {
      setUpdatingId("");
    }
  };

  const deleteTask = async (task: Task) => {
    if (!canDelete || deletingId) return;

    const confirmed = window.confirm(
      `Delete "${task.title}"? This cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingId(task.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/projects/${projectId}/tasks/${task.id}?studioId=${encodeURIComponent(studioId)}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to delete task.");
      }

      await loadTasks();

      setNotice("Task deleted successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete task."
      );
    } finally {
      setDeletingId("");
    }
  };

  return (
    <section className="mt-8 border border-black/10 bg-white p-6 md:p-8">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] tracking-[0.2em] text-[#77766F]">
            PROJECT MANAGEMENT
          </p>

          <h2 className="mt-2 text-2xl font-medium">
            Tasks & milestones
          </h2>

          <p className="mt-2 text-sm text-[#77766F]">
            Organize the work behind this project.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openCreateForm}
            className="bg-[#34483B] px-5 py-3 text-xs tracking-wider text-white hover:bg-[#26372D]"
          >
            + ADD TASK
          </button>
        )}
      </div>

      <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="border border-black/10 bg-[#FAF9F6] p-4">
          <p className="text-[10px] tracking-widest text-[#77766F]">
            TOTAL TASKS
          </p>
          <p className="mt-2 text-2xl font-medium">{totalTaskCount}</p>
        </div>

        <div className="border border-black/10 bg-[#FAF9F6] p-4">
          <p className="text-[10px] tracking-widest text-[#77766F]">
            COMPLETED
          </p>
          <p className="mt-2 text-2xl font-medium">
            {completedCount}
          </p>
        </div>

        <div className="border border-black/10 bg-[#FAF9F6] p-4">
          <p className="text-[10px] tracking-widest text-[#77766F]">
            REMAINING
          </p>
          <p className="mt-2 text-2xl font-medium">
          {Math.max(0, taskSummary.total - completedCount - taskSummary.cancelled)}
          </p>
        </div>

        <div className="border border-red-200 bg-red-50 p-4">
          <p className="text-[10px] tracking-widest text-red-700">
            OVERDUE
          </p>
          <p className="mt-2 text-2xl font-medium text-red-800">
            {overdueCount}
          </p>
        </div>
      </div>

      {notice && (
        <div className="mt-5 border border-[#34483B]/20 bg-[#EDF3ED] px-4 py-3 text-sm text-[#34483B]">
          {notice}
        </div>
      )}

      {error && (
        <div className="mt-5 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={saveTask}
          className="mt-7 space-y-5 border border-[#B9A486]/40 bg-[#FAF9F6] p-5 md:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-medium">
              {editingTask ? "Edit task" : "Create task"}
            </h3>

            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingTask(null);
                setForm(EMPTY_FORM);
              }}
              className="text-xs text-[#77766F] underline"
            >
              CLOSE
            </button>
          </div>

          <div>
            <label className="mb-2 block text-xs text-[#77766F]">
              TASK TITLE *
            </label>
            <input
              required
              maxLength={200}
              value={form.title}
              onChange={(event) =>
                setForm({ ...form, title: event.target.value })
              }
              placeholder="Example: Finalize wedding album"
              className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs text-[#77766F]">
              DESCRIPTION
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(event) =>
                setForm({ ...form, description: event.target.value })
              }
              placeholder="Add task details..."
              className="w-full resize-y border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs text-[#77766F]">
                PRIORITY
              </label>
              <select
                value={form.priority}
                onChange={(event) =>
                  setForm({
                    ...form,
                    priority: event.target.value as TaskPriority,
                  })
                }
                className="w-full border border-black/10 bg-white px-4 py-3 text-sm"
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {label(priority)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs text-[#77766F]">
                STATUS
              </label>
              <select
                value={form.task_status}
                onChange={(event) =>
                  setForm({
                    ...form,
                    task_status: event.target.value as TaskStatus,
                  })
                }
                className="w-full border border-black/10 bg-white px-4 py-3 text-sm"
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {label(status)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs text-[#77766F]">
              DUE DATE
            </label>
            <input
              type="datetime-local"
              value={form.due_at}
              onChange={(event) =>
                setForm({ ...form, due_at: event.target.value })
              }
              className="w-full border border-black/10 bg-white px-4 py-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs text-[#77766F]">
              ASSIGNED MEMBER
            </label>
            <select
              value={form.assigned_to}
              onChange={(event) =>
                setForm({ ...form, assigned_to: event.target.value })
              }
              className="w-full border border-black/10 bg-white px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
            >
              <option value="">Unassigned</option>
              {editingTask?.assigned_to &&
                !membersById.has(editingTask.assigned_to) && (
                  <option value={editingTask.assigned_to}>
                    Existing assignment · {editingTask.assigned_to.slice(0, 8)}
                  </option>
                )}
              {visibleMembers.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.fullName || `${label(member.role)} · ${member.userId.slice(0, 8)}`}
                  {member.userId === editingTask?.assigned_to ? " (current)" : ""}
                </option>
              ))}
            </select>
            {visibleMembersError ? (
              <p className="mt-2 text-xs leading-5 text-amber-800">
                {visibleMembersError} You can leave this task unassigned or keep its current assignment.
              </p>
            ) : (
              <p className="mt-2 text-xs leading-5 text-[#77766F]">
                Leave blank for an unassigned task. Only active members of this studio can be assigned.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-black/10 pt-5">
            <button
              type="button"
              disabled={saving}
              onClick={() => setShowForm(false)}
              className="border border-black/15 px-5 py-3 text-xs tracking-wider"
            >
              CANCEL
            </button>

            <button
              type="submit"
              disabled={saving}
              className="bg-[#34483B] px-6 py-3 text-xs tracking-wider text-white disabled:opacity-50"
            >
              {saving
                ? "SAVING..."
                : editingTask
                  ? "SAVE TASK"
                  : "CREATE TASK"}
            </button>
          </div>
        </form>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <label className="mb-2 block text-[10px] tracking-widest text-[#77766F]">
            SEARCH TASKS
          </label>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search task titles..."
            className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm outline-none focus:border-[#B9A486]"
          />
        </div>

        <div>
          <label className="mb-2 block text-[10px] tracking-widest text-[#77766F]">
            FILTER BY STATUS
          </label>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm"
          >
            <option value="all">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-2 block text-[10px] tracking-widest text-[#77766F]">
            FILTER BY PRIORITY
          </label>
          <select
            value={priorityFilter}
            onChange={(event) => setPriorityFilter(event.target.value)}
            className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm"
          >
            <option value="all">All priorities</option>
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {label(priority)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-2 block text-[10px] tracking-widest text-[#77766F]">
            FILTER BY DEADLINE
          </label>
          <select
            value={deadlineFilter}
            onChange={(event) =>
              setDeadlineFilter(event.target.value as TaskDeadlineFilter)
            }
            className="w-full border border-black/10 bg-[#FAF9F6] px-4 py-3 text-sm"
          >
            <option value="all">All deadlines</option>
            <option value="overdue">Overdue</option>
            <option value="due_soon">Due in the next 7 days</option>
            <option value="no_due_date">No due date</option>
          </select>
        </div>
      </div>

      <div className="mt-6">
        {loading ? (
          <p className="py-10 text-center text-sm text-[#77766F]">
            Loading tasks...
          </p>
        ) : filteredTasks.length === 0 ? (
          <div className="border border-dashed border-black/15 px-5 py-12 text-center">
            <h3 className="text-lg font-medium">No tasks found</h3>
            <p className="mt-2 text-sm text-[#77766F]">
                {tasks.length === 0 && statusFilter === "all" && priorityFilter === "all" && deadlineFilter === "all" && !search.trim()
                ? "Create your first task for this project."
                : "Try changing your filters."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/10">
            {filteredTasks.map((task) => (
              <article key={task.id} className="py-5">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">{task.title}</h3>

                      <span
                        className={`px-2.5 py-1 text-[10px] ${STATUS_STYLES[task.task_status]}`}
                      >
                        {label(task.task_status)}
                      </span>

                      <span
                        className={`text-[10px] font-medium ${PRIORITY_STYLES[task.priority]}`}
                      >
                        {label(task.priority)} priority
                      </span>

                      {isTaskOverdue(task.due_at, task.task_status) && (
                        <span className="bg-red-50 px-2.5 py-1 text-[10px] font-medium text-red-700">
                          OVERDUE
                        </span>
                      )}
                    </div>

                    {task.description && (
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#77766F]">
                        {task.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#77766F]">
                      <span>
                        Due: {formatDueDate(task.due_at)}
                      </span>

                      {task.assigned_to && (
                        <span>
                          Assigned: {membersById.get(task.assigned_to)?.fullName ||
                            `Studio member · ${task.assigned_to.slice(0, 8)}`}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && (
                      <>
                        <select
                          aria-label={`Status for ${task.title}`}
                          value={task.task_status}
                          disabled={updatingId === task.id}
                          onChange={(event) =>
                            void updateTaskField(
                              task,
                              "task_status",
                              event.target.value as TaskStatus
                            )
                          }
                          className="border border-black/10 bg-[#FAF9F6] px-3 py-2 text-xs"
                        >
                          {STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {label(status)}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => openEditForm(task)}
                          className="border border-black/15 px-3 py-2 text-xs hover:bg-[#FAF9F6]"
                        >
                          EDIT
                        </button>
                      </>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        disabled={deletingId === task.id}
                        onClick={() => void deleteTask(task)}
                        className="border border-red-200 px-3 py-2 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        {deletingId === task.id ? "DELETING..." : "DELETE"}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      {!loading && (
        <div className="mt-5 flex flex-col gap-3 border-t border-black/10 pt-4 text-xs text-[#77766F] sm:flex-row sm:items-center sm:justify-between">
          <p>
            Showing {tasks.length} of {totalTaskCount} matching tasks. Search and filters apply across the project.
          </p>
          {tasksHaveMore && (
            <button
              type="button"
              onClick={() => void loadMoreTasks()}
              disabled={loadingMoreTasks}
              className="w-fit border border-[#34483B] px-4 py-2 text-xs font-medium text-[#34483B] disabled:cursor-wait disabled:opacity-60"
            >
              {loadingMoreTasks ? "LOADING..." : "LOAD MORE TASKS"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
