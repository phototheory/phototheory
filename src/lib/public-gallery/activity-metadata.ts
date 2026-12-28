
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SafeGalleryActivityMetadata = {
  source?: "public_gallery";
  fileName?: string;
  commentId?: string;
};

export function sanitizeGalleryActivityMetadata(
  value: unknown
): SafeGalleryActivityMetadata {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return {};
  }

  const metadata = value as Record<string, unknown>;

  const safe: SafeGalleryActivityMetadata = {};

  if (metadata.source === "public_gallery") {
    safe.source = "public_gallery";
  }

  const rawFileName =
    typeof metadata.fileName === "string"
      ? metadata.fileName
      : typeof metadata.filename === "string"
        ? metadata.filename
        : null;

  if (rawFileName !== null) {
    const fileName = rawFileName
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .trim()
      .slice(0, 255);

    if (fileName) {
      safe.fileName = fileName;
    }
  }

  if (
    typeof metadata.commentId === "string" &&
    UUID_REGEX.test(metadata.commentId)
  ) {
    safe.commentId = metadata.commentId;
  }

  return safe;
}
