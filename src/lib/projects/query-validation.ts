const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PROJECT_SORT_FIELDS = [
  "created_at",
  "updated_at",
  "name",
  "event_date",
  "status",
] as const;

export type ProjectSortField = (typeof PROJECT_SORT_FIELDS)[number];

export function isValidProjectClientId(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function normalizeProjectSearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}\s@+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

export function isProjectSortField(value: string): value is ProjectSortField {
  return PROJECT_SORT_FIELDS.some((field) => field === value);
}

export function isValidProjectDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
