export function uploadProgressPercent(loaded: number, total: number): number {
  if (!Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }

  return Math.min(100, Math.max(0, Math.round((loaded / total) * 100)));
}

export function uploadResultKey(index: number, fileName: string): string {
  return `${index}:${fileName}`;
}

export function hasExactPhotoOrder(
  existingIds: string[],
  requestedIds: unknown
): requestedIds is string[] {
  if (!Array.isArray(requestedIds) || requestedIds.length !== existingIds.length) {
    return false;
  }

  if (!requestedIds.every((id) => typeof id === "string")) {
    return false;
  }

  const existing = new Set(existingIds);
  const requested = new Set(requestedIds);

  return (
    requested.size === requestedIds.length &&
    requested.size === existing.size &&
    requestedIds.every((id) => existing.has(id))
  );
}
