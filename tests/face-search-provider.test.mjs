import assert from "node:assert/strict";
import test from "node:test";

import { getFaceEmbeddingProviderConfig, isFaceEmbeddingProviderHealthy, isFaceProcessingConfigured, parseFaceEmbeddingProviderResponse } from "../src/lib/face-search/provider.ts";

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

const completeEnvironment = {
  FACE_PROCESSING_WORKER_SECRET: "worker-secret",
  FACE_EMBEDDING_PROVIDER_URL: "https://embeddings.example.com/v1/face",
  FACE_EMBEDDING_PROVIDER_TOKEN: "provider-token",
  FACE_EMBEDDING_MODEL_NAME: "commercial-face-model",
  FACE_EMBEDDING_MODEL_VERSION: "1.0.0",
};

test("keeps face processing disabled until every server setting is present", () => {
  assert.equal(isFaceProcessingConfigured({}), false);
  assert.equal(isFaceProcessingConfigured({
    ...completeEnvironment,
    FACE_EMBEDDING_MODEL_VERSION: "",
  }), false);
  assert.equal(isFaceProcessingConfigured(completeEnvironment), true);
});

test("rejects insecure or credential-bearing provider URLs", () => {
  assert.equal(isFaceProcessingConfigured({
    ...completeEnvironment,
    FACE_EMBEDDING_PROVIDER_URL: "http://embeddings.example.com/v1/face",
  }), false);
  assert.equal(isFaceProcessingConfigured({
    ...completeEnvironment,
    FACE_EMBEDDING_PROVIDER_URL: "https://user:password@embeddings.example.com/v1/face",
  }), false);
});

test("returns provider secrets only from the server configuration helper", () => {
  const config = getFaceEmbeddingProviderConfig(completeEnvironment);
  assert.equal(config?.endpoint, completeEnvironment.FACE_EMBEDDING_PROVIDER_URL);
  assert.equal(config?.modelName, "commercial-face-model");
  assert.equal(config?.workerSecret, "worker-secret");
});

test("provider health check requests only the HTTPS health endpoint", async () => {
  let requestedUrl = "";
  const healthy = await isFaceEmbeddingProviderHealthy(completeEnvironment, async (url) => {
    requestedUrl = String(url);
    return new Response("", { status: 200 });
  });

  assert.equal(healthy, true);
  assert.equal(requestedUrl, "https://embeddings.example.com/health");
});

test("provider health check fails closed for non-OK and unreachable services", async () => {
  const unavailable = await isFaceEmbeddingProviderHealthy(
    completeEnvironment,
    async () => new Response("", { status: 503 })
  );
  const unreachable = await isFaceEmbeddingProviderHealthy(
    completeEnvironment,
    async () => { throw new Error("network unavailable"); }
  );
  const missingConfiguration = await isFaceEmbeddingProviderHealthy({}, async () => {
    throw new Error("fetch must not be called without config");
  });

  assert.equal(unavailable, false);
  assert.equal(unreachable, false);
  assert.equal(missingConfiguration, false);
});
