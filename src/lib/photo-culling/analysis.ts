import { createHash } from "node:crypto";
import sharp from "sharp";

export const MAX_CULLING_IMAGE_BYTES = 25 * 1024 * 1024;

const EXPECTED_FORMATS: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export type PhotoCullingAnalysis = {
  width: number;
  height: number;
  sharpnessScore: number;
  exposureScore: number;
  resolutionScore: number;
  qualityScore: number;
  flags: string[];
  exactHash: string;
  perceptualHash: string;
};

function score(value: number) {
  return Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
}

function createDifferenceHash(pixels: Buffer) {
  let bits = "";

  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = pixels[y * 9 + x];
      const right = pixels[y * 9 + x + 1];
      bits += left > right ? "1" : "0";
    }
  }

  let hex = "";
  for (let index = 0; index < 64; index += 4) {
    hex += Number.parseInt(bits.slice(index, index + 4), 2).toString(16);
  }

  return hex.padStart(16, "0");
}

export function hammingDistance(left: string, right: string) {
  if (!/^[0-9a-f]{16}$/i.test(left) || !/^[0-9a-f]{16}$/i.test(right)) {
    return Number.POSITIVE_INFINITY;
  }

  let distance = 0;
  for (let index = 0; index < 16; index += 1) {
    let value = Number.parseInt(left[index], 16) ^ Number.parseInt(right[index], 16);
    while (value > 0) {
      distance += value & 1;
      value >>= 1;
    }
  }

  return distance;
}

export async function analyzePhotoBuffer(
  input: Buffer,
  expectedMime: string
): Promise<PhotoCullingAnalysis> {
  if (
    !Buffer.isBuffer(input) ||
    input.length < 1 ||
    input.length > MAX_CULLING_IMAGE_BYTES
  ) {
    throw new Error("Image must be between 1 byte and 25 MB.");
  }

  const expectedFormat = EXPECTED_FORMATS[expectedMime];
  if (!expectedFormat) {
    throw new Error("Unsupported image type.");
  }

  const image = sharp(input, {
    limitInputPixels: 80_000_000,
    failOn: "error",
  });
  const metadata = await image.metadata();

  if (
    metadata.format !== expectedFormat ||
    !metadata.width ||
    !metadata.height
  ) {
    throw new Error("Image content does not match its declared MIME type.");
  }

  const normalized = image.rotate();
  const oriented = await normalized.metadata();
  const width = oriented.width;
  const height = oriented.height;

  if (!width || !height) {
    throw new Error("Unable to read image dimensions.");
  }

  const [analysisPixels, hashPixels] = await Promise.all([
    normalized
      .clone()
      .greyscale()
      .resize({ width: 256, height: 256, fit: "fill" })
      .raw()
      .toBuffer(),
    normalized
      .clone()
      .greyscale()
      .resize({ width: 9, height: 8, fit: "fill" })
      .raw()
      .toBuffer(),
  ]);

  let sum = 0;
  let clipped = 0;
  for (const pixel of analysisPixels) {
    sum += pixel;
    if (pixel <= 5 || pixel >= 250) clipped += 1;
  }

  const mean = sum / analysisPixels.length;
  const clippedPercent = (clipped / analysisPixels.length) * 100;

  let laplacianSum = 0;
  let laplacianSquaredSum = 0;
  let sampleCount = 0;

  for (let y = 1; y < 255; y += 1) {
    for (let x = 1; x < 255; x += 1) {
      const index = y * 256 + x;
      const value =
        analysisPixels[index - 256] +
        analysisPixels[index - 1] * 1 +
        analysisPixels[index + 1] * 1 +
        analysisPixels[index + 256] -
        analysisPixels[index] * 4;

      laplacianSum += value;
      laplacianSquaredSum += value * value;
      sampleCount += 1;
    }
  }

  const laplacianMean = laplacianSum / sampleCount;
  const laplacianVariance =
    laplacianSquaredSum / sampleCount - laplacianMean * laplacianMean;

  const sharpnessScore = score((Math.max(0, laplacianVariance) / 18) * 100);
  const exposurePenalty =
    Math.abs(mean - 128) * 0.65 + clippedPercent * 2.2;
  const exposureScore = score(100 - exposurePenalty);
  const shortEdge = Math.min(width, height);
  const resolutionScore =
    shortEdge >= 1600 ? 100 :
    shortEdge >= 1200 ? 90 :
    shortEdge >= 800 ? 75 :
    shortEdge >= 500 ? 55 : 30;

  const qualityScore = score(
    sharpnessScore * 0.5 +
    exposureScore * 0.3 +
    resolutionScore * 0.2
  );

  const flags: string[] = [];
  if (sharpnessScore < 35) flags.push("possible_blur");
  if (exposureScore < 45) flags.push("exposure_issue");
  if (resolutionScore < 55) flags.push("low_resolution");
  if (clippedPercent > 18) flags.push("high_clipping");

  return {
    width,
    height,
    sharpnessScore,
    exposureScore,
    resolutionScore,
    qualityScore,
    flags,
    exactHash: createHash("sha256").update(input).digest("hex"),
    perceptualHash: createDifferenceHash(hashPixels),
  };
}
