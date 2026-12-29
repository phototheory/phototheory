#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
MODEL_DIR="$ROOT/models"
mkdir -p "$MODEL_DIR"

AURAFACE_URL="https://huggingface.co/fal/AuraFace-v1/resolve/94ee6ceb788a98a88807db884ae1f00d7e070d23/glintr100.onnx"
YUNET_URL="https://huggingface.co/pollen-robotics/face_detection_yunet_2023mar/resolve/main/face_detection_yunet_2023mar.onnx"

download() {
  local url="$1"
  local destination="$2"
  local expected_sha="$3"

  if [[ -f "$destination" ]]; then
    echo "Found $destination; verifying checksum."
  else
    echo "Downloading $(basename "$destination")"
    curl --fail --location --retry 3 --retry-all-errors --output "$destination.tmp" "$url"
    mv "$destination.tmp" "$destination"
  fi

  local actual_sha
  actual_sha="$(sha256sum "$destination" | awk '{print $1}')"
  if [[ "$actual_sha" != "$expected_sha" ]]; then
    rm -f "$destination"
    echo "Checksum mismatch for $(basename "$destination")." >&2
    exit 1
  fi
}

download \
  "$AURAFACE_URL" \
  "$MODEL_DIR/glintr100.onnx" \
  "a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60"

download \
  "$YUNET_URL" \
  "$MODEL_DIR/face_detection_yunet_2023mar.onnx" \
  "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"

curl --fail --location --retry 3 --retry-all-errors \
  --output "$MODEL_DIR/AuraFace-LICENSE.md" \
  "https://huggingface.co/fal/AuraFace-v1/resolve/94ee6ceb788a98a88807db884ae1f00d7e070d23/LICENSE.md"

curl --fail --location --retry 3 --retry-all-errors \
  --output "$MODEL_DIR/YuNet-LICENSE" \
  "https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/face_detection_yunet/LICENSE"

echo "Both model files passed SHA-256 verification. License files were downloaded beside the models."
