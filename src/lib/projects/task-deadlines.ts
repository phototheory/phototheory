export type TaskDeadlineFilter = "all" | "overdue" | "due_soon" | "no_due_date";

const FINISHED_TASK_STATUSES = new Set(["completed", "cancelled"]);
const DUE_SOON_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function isTaskOverdue(
  dueAt: string | null,
  status: string,
  now = Date.now()
): boolean {
  if (!dueAt || FINISHED_TASK_STATUSES.has(status)) return false;

  const dueTime = Date.parse(dueAt);
  return Number.isFinite(dueTime) && dueTime < now;
}

export function matchesTaskDeadlineFilter(
  dueAt: string | null,
  status: string,
  filter: TaskDeadlineFilter,
  now = Date.now()
): boolean {
  if (filter === "all") return true;
  if (filter === "no_due_date") return !dueAt;
  if (filter === "overdue") return isTaskOverdue(dueAt, status, now);
  if (!dueAt || FINISHED_TASK_STATUSES.has(status)) return false;

  const dueTime = Date.parse(dueAt);
  return (
    Number.isFinite(dueTime) &&
    dueTime >= now &&
    dueTime <= now + DUE_SOON_WINDOW_MS
  );
}
