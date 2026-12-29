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
