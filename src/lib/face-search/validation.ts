export type FaceRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Accept only the exact normalized rectangle persisted by the face-job RPC.
 * Reject extra keys so untrusted metadata cannot silently change semantics.
 */
export function isValidFaceRegion(value: unknown): value is FaceRegion {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const region = value as Record<string, unknown>;
  const keys = Object.keys(region).sort();
  if (keys.length !== 4 || keys.join(",") !== "height,width,x,y") return false;

  const { x, y, width, height } = region;
  if (
    typeof x !== "number" || typeof y !== "number"
    || typeof width !== "number" || typeof height !== "number"
    || !Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(width) || !Number.isFinite(height)
  ) return false;

  return x >= 0 && y >= 0 && width > 0 && height > 0
    && x + width <= 1 && y + height <= 1;
}

/** Provider embeddings must be finite, non-empty, and exactly 512-dimensional. */
export function isValidFaceEmbedding(value: unknown): value is number[] {
  return Array.isArray(value)
    && value.length === 512
    && value.every((item) => typeof item === "number" && Number.isFinite(item))
    && value.some((item) => item !== 0);
}

/**
 * Gallery photo object keys are deliberately flat and scoped to the exact
 * studio/gallery pair. This prevents service-role workers signing or reading
 * a key that points into another gallery.
 */
export function isValidGalleryPhotoStorageKey(
  key: unknown,
  studioId: string,
  galleryId: string
): key is string {
  if (typeof key !== "string" || key.length > 512) return false;
  const prefix = `${studioId}/${galleryId}/`;
  if (!key.startsWith(prefix)) return false;
  const filename = key.slice(prefix.length);
  return filename.length > 0
    && filename.length <= 255
    && filename !== "."
    && filename !== ".."
    && !filename.includes("/")
    && !filename.includes("\\")
    && !filename.includes("..")
    && !/[\u0000-\u001F\u007F]/.test(filename);
}

/** Convert source dimensions to the orientation used by Sharp's rotate() step. */
export function getOrientedImageDimensions(
  width: number | undefined,
  height: number | undefined,
  orientation: number | undefined
): { width: number; height: number } | null {
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || (width ?? 0) < 1 || (height ?? 0) < 1
    || (orientation !== undefined && (!Number.isInteger(orientation) || orientation < 1 || orientation > 8))
  ) {
    return null;
  }

  const sourceWidth = width as number;
  const sourceHeight = height as number;
  return orientation !== undefined && [5, 6, 7, 8].includes(orientation)
    ? { width: sourceHeight, height: sourceWidth }
    : { width: sourceWidth, height: sourceHeight };
}

/** Convert a normalized face rectangle into safe pixel crop bounds. */
export function getFaceRegionPixelBounds(
  region: unknown,
  imageWidth: number,
  imageHeight: number
): { left: number; top: number; width: number; height: number } | null {
  if (
    !isValidFaceRegion(region)
    || !Number.isSafeInteger(imageWidth) || !Number.isSafeInteger(imageHeight)
    || imageWidth < 1 || imageHeight < 1
  ) {
    return null;
  }

  const left = Math.max(0, Math.min(imageWidth - 1, Math.floor(region.x * imageWidth)));
  const top = Math.max(0, Math.min(imageHeight - 1, Math.floor(region.y * imageHeight)));
  const right = Math.max(left + 1, Math.min(imageWidth, Math.ceil((region.x + region.width) * imageWidth)));
  const bottom = Math.max(top + 1, Math.min(imageHeight, Math.ceil((region.y + region.height) * imageHeight)));

  return { left, top, width: right - left, height: bottom - top };
}
