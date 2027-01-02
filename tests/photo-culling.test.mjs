import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

import {
  analyzePhotoBuffer,
  hammingDistance,
  MAX_CULLING_IMAGE_BYTES,
} from "../src/lib/photo-culling/analysis.ts";

async function createImage({
  width = 128,
  height = 128,
  pixel = (x, y) => ((x + y) % 2 ? 240 : 15),
} = {}) {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = pixel(x, y);
      const offset = (y * width + x) * 3;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
    .jpeg()
    .toBuffer();
}

test("calculates bounded culling metrics and stable image hashes", async () => {
  const image = await createImage();
  const first = await analyzePhotoBuffer(image, "image/jpeg");
  const second = await analyzePhotoBuffer(image, "image/jpeg");

  for (const value of [
    first.sharpnessScore,
    first.exposureScore,
    first.resolutionScore,
    first.qualityScore,
  ]) {
    assert.ok(value >= 0 && value <= 100);
  }

  assert.equal(first.exactHash, second.exactHash);
  assert.equal(first.perceptualHash, second.perceptualHash);
  assert.match(first.exactHash, /^[0-9a-f]{64}$/);
  assert.match(first.perceptualHash, /^[0-9a-f]{16}$/);
  assert.ok(first.flags.includes("low_resolution"));
});

test("rejects unsupported or mismatched image types", async () => {
  const image = await createImage();
  await assert.rejects(
    analyzePhotoBuffer(image, "image/png"),
    /does not match/
  );
  await assert.rejects(
    analyzePhotoBuffer(image, "image/gif"),
    /Unsupported/
  );
});

test("rejects empty and oversized buffers", async () => {
  await assert.rejects(analyzePhotoBuffer(Buffer.alloc(0), "image/jpeg"));
  await assert.rejects(
    analyzePhotoBuffer(Buffer.alloc(MAX_CULLING_IMAGE_BYTES + 1), "image/jpeg")
  );
});

test("computes perceptual hash distance safely", () => {
  assert.equal(hammingDistance("0000000000000000", "0000000000000000"), 0);
  assert.equal(hammingDistance("0000000000000000", "0000000000000001"), 1);
  assert.equal(hammingDistance("0000000000000000", "ffffffffffffffff"), 64);
  assert.equal(hammingDistance("invalid", "0000000000000000"), Number.POSITIVE_INFINITY);
});
