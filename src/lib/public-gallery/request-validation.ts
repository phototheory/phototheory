
export function isJsonObject(
  value: unknown
): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export const MAX_PUBLIC_JSON_BODY_BYTES = 8 * 1024;

export async function parsePublicJsonBody(
  request: Request,
  maxBytes = MAX_PUBLIC_JSON_BODY_BYTES
): Promise<Record<string, unknown> | null> {
  const contentType = request.headers.get("content-type") ?? "";

  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return null;
  }

  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return null;

    const declaredLength = Number(contentLength);

    if (
      !Number.isSafeInteger(declaredLength) ||
      declaredLength > maxBytes
    ) {
      return null;
    }
  }

  if (!request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }

      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }

  try {
    const body = new Uint8Array(totalBytes);
    let offset = 0;

    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body)
    );

    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function parseCommentPage(value: string | null): number | null {
  if (value === null) return 0;
  if (!/^\d{1,5}$/.test(value)) return null;

  const page = Number(value);
  return Number.isSafeInteger(page) && page <= 10_000 ? page : null;
}

export const PUBLIC_COMMENT_PAGE_SIZE = 100;
