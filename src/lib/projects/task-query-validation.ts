export const TASK_QUERY_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "cancelled",
] as const;

export const TASK_QUERY_PRIORITIES = [
  "low",
  "medium",
  "high",
  "urgent",
] as const;

export const TASK_DEADLINE_FILTERS = [
  "all",
  "overdue",
  "due_soon",
  "no_due_date",
] as const;

export type TaskQueryStatus = (typeof TASK_QUERY_STATUSES)[number];
export type TaskQueryPriority = (typeof TASK_QUERY_PRIORITIES)[number];
export type TaskQueryDeadline = (typeof TASK_DEADLINE_FILTERS)[number];

export function normalizeTaskSearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}\s@+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function isTaskQueryStatus(value: string): value is TaskQueryStatus {
  return TASK_QUERY_STATUSES.some((status) => status === value);
}

export function isTaskQueryPriority(value: string): value is TaskQueryPriority {
  return TASK_QUERY_PRIORITIES.some((priority) => priority === value);
}

export function isTaskQueryDeadline(value: string): value is TaskQueryDeadline {
  return TASK_DEADLINE_FILTERS.some((filter) => filter === value);
}
