import assert from "node:assert/strict";
import test from "node:test";

import { parseFaceEmbeddingProviderResponse } from "../src/lib/face-search/provider.ts";

const validEmbedding = Array.from({ length: 512 }, (_, index) => index === 0 ? 0.125 : 0);

test("accepts a 512-dimensional finite embedding and optional quality score", () => {
  const result = parseFaceEmbeddingProviderResponse({
    embedding: validEmbedding,
    quality_score: 0.92,
  });

  assert.equal(result.embedding.length, 512);
  assert.equal(result.qualityScore, 0.92);
});

test("accepts an omitted quality score", () => {
  const result = parseFaceEmbeddingProviderResponse({ embedding: validEmbedding });
  assert.equal(result.qualityScore, null);
});

test("rejects non-object provider payloads", () => {
  for (const value of [null, [], "invalid", 42]) {
    assert.throws(() => parseFaceEmbeddingProviderResponse(value), /invalid response/);
  }
});

test("rejects embeddings with incorrect dimensions or unsafe values", () => {
  assert.throws(() => parseFaceEmbeddingProviderResponse({ embedding: Array(511).fill(0.1) }), /512 finite/);
  const infinity = [...validEmbedding];
  infinity[20] = Number.POSITIVE_INFINITY;
  assert.throws(() => parseFaceEmbeddingProviderResponse({ embedding: infinity }), /512 finite/);
  assert.throws(() => parseFaceEmbeddingProviderResponse({ embedding: Array(512).fill(0) }), /512 finite/);
});

test("rejects invalid quality scores rather than silently clamping them", () => {
  for (const quality_score of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY, "0.9"]) {
    assert.throws(
      () => parseFaceEmbeddingProviderResponse({ embedding: validEmbedding, quality_score }),
      /quality_score/
    );
  }
});
