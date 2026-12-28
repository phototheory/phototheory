export const MAX_PAGINATION_PAGE = 10_000;

export function parsePaginationPage(value: string | null): number | null {
  if (value === null) return 0;
  if (!/^\d{1,5}$/.test(value)) return null;

  const page = Number(value);
  return Number.isSafeInteger(page) && page <= MAX_PAGINATION_PAGE
    ? page
    : null;
}

export function paginationRange(page: number, pageSize: number) {
  const from = page * pageSize;
  return { from, through: from + pageSize };
}
