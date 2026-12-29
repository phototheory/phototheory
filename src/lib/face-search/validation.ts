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
    && !/[\\u0000-\\u001F\\u007F]/.test(filename);
}
