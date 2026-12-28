export const GALLERY_PHOTO_PAGE_SIZE = 100;

export function parseGalleryPhotoPage(value: string | null): number | null {
  if (value === null) return 0;
  if (!/^\d{1,5}$/.test(value)) return null;

  const page = Number(value);
  return Number.isSafeInteger(page) && page <= 10_000 ? page : null;
}

export function galleryPhotoRange(page: number) {
  const from = page * GALLERY_PHOTO_PAGE_SIZE;
  return { from, through: from + GALLERY_PHOTO_PAGE_SIZE };
}

export function pageAfterPhotoDeletion(
  currentPage: number,
  currentTotal: number,
  deletedCount: number
) {
  const remaining = Math.max(0, currentTotal - deletedCount);
  const lastPage = Math.max(
    0,
    Math.ceil(remaining / GALLERY_PHOTO_PAGE_SIZE) - 1
  );

  return Math.min(currentPage, lastPage);
}
