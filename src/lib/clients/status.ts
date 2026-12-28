export const CLIENT_ARCHIVE_STATUSES = ["active", "archived"] as const;

export type ClientArchiveStatus = (typeof CLIENT_ARCHIVE_STATUSES)[number];
export type ClientListFilter = "all" | "current" | "archived";

export function isClientArchiveStatus(
  value: unknown
): value is ClientArchiveStatus {
  return CLIENT_ARCHIVE_STATUSES.includes(value as ClientArchiveStatus);
}

export function canManageClientArchive(role: string): boolean {
  return role === "owner" || role === "admin";
}

export function matchesClientListFilter(
  status: string | null | undefined,
  filter: ClientListFilter
): boolean {
  if (filter === "all") return true;
  if (filter === "archived") return status === "archived";
  return status !== "archived";
}
