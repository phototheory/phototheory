import { isValidFaceEmbedding } from "./validation.ts";

export type FaceEmbeddingProviderResult = {
  embedding: number[];
  qualityScore: number | null;
};

/**
 * Parse the documented provider response without trusting its JSON shape.
 * The worker separately enforces the response byte limit before calling this.
 */
export function parseFaceEmbeddingProviderResponse(
  value: unknown
): FaceEmbeddingProviderResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Face provider returned an invalid response.");
  }

  const result = value as Record<string, unknown>;
  if (!isValidFaceEmbedding(result.embedding)) {
    throw new Error("Face provider must return exactly 512 finite embedding values.");
  }

  let qualityScore: number | null = null;
  if (result.quality_score !== undefined && result.quality_score !== null) {
    if (
      typeof result.quality_score !== "number"
      || !Number.isFinite(result.quality_score)
      || result.quality_score < 0
      || result.quality_score > 1
    ) {
      throw new Error("Face provider quality_score must be a finite number between 0 and 1.");
    }
    qualityScore = result.quality_score;
  }

  return { embedding: result.embedding, qualityScore };
}

/**
 * Return only server-side provider configuration. Never serialize this object
 * into a browser response because it contains the provider bearer token.
 */
export function getFaceEmbeddingProviderConfig(
  env: Record<string, string | undefined> = process.env
) {
  const workerSecret = env.FACE_PROCESSING_WORKER_SECRET?.trim();
  const providerUrl = env.FACE_EMBEDDING_PROVIDER_URL?.trim();
  const providerToken = env.FACE_EMBEDDING_PROVIDER_TOKEN?.trim();
  const modelName = env.FACE_EMBEDDING_MODEL_NAME?.trim();
  const modelVersion = env.FACE_EMBEDDING_MODEL_VERSION?.trim();

  if (!workerSecret || !providerUrl || !providerToken || !modelName || !modelVersion) {
    return null;
  }

  let endpoint: URL;
  try {
    endpoint = new URL(providerUrl);
  } catch {
    return null;
  }

  if (
    endpoint.protocol !== "https:"
    || !endpoint.hostname
    || endpoint.username
    || endpoint.password
  ) {
    return null;
  }

  return {
    workerSecret,
    endpoint: endpoint.toString(),
    providerToken,
    modelName,
    modelVersion,
  };
}

export function isFaceProcessingConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return getFaceEmbeddingProviderConfig(env) !== null;
}

/**
 * Verify that the configured self-hosted provider is reachable and has finished
 * loading its models. This only requests the small health endpoint; no image or
 * biometric data is sent.
 */
export async function isFaceEmbeddingProviderHealthy(
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch
): Promise<boolean> {
  const config = getFaceEmbeddingProviderConfig(env);
  if (!config) return false;

  try {
    const healthUrl = new URL("/health", config.endpoint);
    const response = await fetcher(healthUrl, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    return response.ok && !response.redirected;
  } catch {
    return false;
  }
}
