import assert from "node:assert/strict";
import test from "node:test";

import {
  getFaceRegionPixelBounds,
  getOrientedImageDimensions,
  isValidFaceEmbedding,
  isValidFaceRegion,
  isValidGalleryPhotoStorageKey,
} from "../src/lib/face-search/validation.ts";

const studioId = "188881aa-3cea-4caa-9695-8e27d625410e";
const galleryId = "0a1e38fe-f64b-49f8-9311-056285095263";

test("accepts only a finite normalized face rectangle with exact keys", () => {
  assert.equal(isValidFaceRegion({ x: 0.2, y: 0.1, width: 0.3, height: 0.4 }), true);
  assert.equal(isValidFaceRegion({ x: 0, y: 0, width: 1, height: 1 }), true);
  assert.equal(isValidFaceRegion({ x: 0.9, y: 0, width: 0.2, height: 0.2 }), false);
  assert.equal(isValidFaceRegion({ x: 0, y: 0, width: 0, height: 0.2 }), false);
  assert.equal(isValidFaceRegion({ x: Number.NaN, y: 0, width: 0.2, height: 0.2 }), false);
  assert.equal(isValidFaceRegion({ x: 0, y: 0, width: 0.2, height: 0.2, consentId: "unexpected" }), false);
  assert.equal(isValidFaceRegion(null), false);
  assert.equal(isValidFaceRegion([]), false);
});

test("accepts only non-zero finite 512-dimensional embeddings", () => {
  const valid = Array.from({ length: 512 }, (_, index) => index === 0 ? 0.25 : 0);
  assert.equal(isValidFaceEmbedding(valid), true);
  assert.equal(isValidFaceEmbedding(Array(511).fill(0.1)), false);
  assert.equal(isValidFaceEmbedding(Array(513).fill(0.1)), false);
  assert.equal(isValidFaceEmbedding(Array(512).fill(0)), false);
  const withInfinity = Array(512).fill(0.1);
  withInfinity[42] = Number.POSITIVE_INFINITY;
  assert.equal(isValidFaceEmbedding(withInfinity), false);
  const withString = Array(512).fill(0.1);
  withString[42] = "0.1";
  assert.equal(isValidFaceEmbedding(withString), false);
});

test("accepts only flat photo keys inside the exact gallery prefix", () => {
  const valid = `${studioId}/${galleryId}/photo-123.webp`;
  assert.equal(isValidGalleryPhotoStorageKey(valid, studioId, galleryId), true);
  assert.equal(isValidGalleryPhotoStorageKey(`${studioId}/other-gallery/photo.webp`, studioId, galleryId), false);
  assert.equal(isValidGalleryPhotoStorageKey(`${studioId}/${galleryId}/../private.pdf`, studioId, galleryId), false);
  assert.equal(isValidGalleryPhotoStorageKey(`${studioId}/${galleryId}/nested/photo.webp`, studioId, galleryId), false);
  assert.equal(isValidGalleryPhotoStorageKey(`${studioId}/${galleryId}/photo\\\\private.webp`, studioId, galleryId), false);
  assert.equal(isValidGalleryPhotoStorageKey("", studioId, galleryId), false);
  assert.equal(isValidGalleryPhotoStorageKey(null, studioId, galleryId), false);
});

test("maps EXIF orientations to the dimensions used by normalized face selections", () => {
  assert.deepEqual(getOrientedImageDimensions(4000, 3000, 1), { width: 4000, height: 3000 });
  assert.deepEqual(getOrientedImageDimensions(4000, 3000, 6), { width: 3000, height: 4000 });
  assert.deepEqual(getOrientedImageDimensions(4000, 3000, 8), { width: 3000, height: 4000 });
  assert.equal(getOrientedImageDimensions(0, 3000, 1), null);
  assert.equal(getOrientedImageDimensions(4000, 3000, 9), null);
});

test("converts normalized face rectangles to bounded integer crop coordinates", () => {
  assert.deepEqual(
    getFaceRegionPixelBounds({ x: 0.25, y: 0.5, width: 0.5, height: 0.25 }, 400, 200),
    { left: 100, top: 100, width: 200, height: 50 }
  );
  assert.deepEqual(
    getFaceRegionPixelBounds({ x: 0, y: 0, width: 1, height: 1 }, 400, 200),
    { left: 0, top: 0, width: 400, height: 200 }
  );
  assert.equal(getFaceRegionPixelBounds({ x: 1, y: 0, width: 0, height: 1 }, 400, 200), null);
  assert.equal(getFaceRegionPixelBounds({ x: 0, y: 0, width: 1, height: 1 }, 0, 200), null);
});
