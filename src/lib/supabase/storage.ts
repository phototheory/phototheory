
import sharp from "sharp";

export const MAX_IMAGE_SIZE = 25 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type MultipartFormResult =
  | { ok: true; formData: FormData }
  | { ok: false; reason: "invalid_request" | "too_large" };

export async function readMultipartFormData(
  request: Request,
  maxRequestBytes: number
): Promise<MultipartFormResult> {
  const contentType = request.headers.get("content-type");

  if (
    !contentType ||
    !/^multipart\/form-data\s*;/i.test(contentType) ||
    !Number.isSafeInteger(maxRequestBytes) ||
    maxRequestBytes < 1
  ) {
    return { ok: false, reason: "invalid_request" };
  }

  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      return { ok: false, reason: "invalid_request" };
    }

    if (Number(contentLength) > maxRequestBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (!request.body) {
    return { ok: false, reason: "invalid_request" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;

      if (totalBytes > maxRequestBytes) {
        await reader.cancel();
        return { ok: false, reason: "too_large" };
      }

      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "invalid_request" };
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;

  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const parsed = await new Response(body, {
      headers: { "Content-Type": contentType },
    }).formData();

    return { ok: true, formData: parsed };
  } catch {
    return { ok: false, reason: "invalid_request" };
  }
}

const EXPECTED_FORMATS: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export type ProcessedImage = {
  preview: Buffer;
  thumbnail: Buffer;
  width: number;
  height: number;
};

export async function processImage(
  input: Buffer,
  expectedMime: string
): Promise<ProcessedImage> {
  const image = sharp(input, {
    limitInputPixels: 80_000_000,
    failOn: "error",
  });

  const metadata = await image.metadata();

  if (
    !metadata.format ||
    metadata.format !== EXPECTED_FORMATS[expectedMime]
  ) {
    throw new Error("Image content does not match its declared MIME type.");
  }

  const normalizedImage = image.rotate();

  const [preview, thumbnail] = await Promise.all([
    normalizedImage
      .clone()
      .resize({
        width: 2400,
        height: 2400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 85, effort: 4 })
      .toBuffer({ resolveWithObject: true }),

    normalizedImage
      .clone()
      .resize({
        width: 500,
        height: 500,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 78, effort: 4 })
      .toBuffer({ resolveWithObject: true }),
  ]);

  return {
    preview: preview.data,
    thumbnail: thumbnail.data,
    width: preview.info.width,
    height: preview.info.height,
  };
}
