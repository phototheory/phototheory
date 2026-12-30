from __future__ import annotations

import asyncio
import base64
import binascii
import hmac
import os
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

MAX_REQUEST_BYTES = 5 * 1024 * 1024
MAX_IMAGE_BYTES = 3 * 1024 * 1024
MAX_IMAGE_PIXELS = 12_000_000
EMBEDDING_DIMENSIONS = 512

ARCFACE_TEMPLATE = np.asarray(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)


@dataclass
class Runtime:
    session: ort.InferenceSession
    detector: cv2.FaceDetectorYN
    input_name: str
    input_layout: str
    model_name: str
    model_version: str


app = FastAPI(
    title="PHOTOTHEORY Face Embedding Provider",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
runtime: Runtime | None = None
inference_lock = asyncio.Lock()


def _required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Required environment variable {name} is missing.")
    return value


def _load_runtime() -> Runtime:
    model_path = _required_env("FACE_RECOGNITION_MODEL_PATH")
    detector_path = _required_env("FACE_DETECTOR_MODEL_PATH")
    model_name = _required_env("FACE_EMBEDDING_MODEL_NAME")
    model_version = _required_env("FACE_EMBEDDING_MODEL_VERSION")

    if not os.path.isfile(model_path) or not os.path.isfile(detector_path):
        raise RuntimeError("Face model files are missing. Mount both licensed model files.")

    options = ort.SessionOptions()
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.intra_op_num_threads = max(1, min(4, os.cpu_count() or 1))
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        model_path,
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )

    model_input = session.get_inputs()[0]
    shape = model_input.shape
    if len(shape) != 4 or shape[0] not in (1, "batch", None):
        raise RuntimeError("Recognition model must accept a single four-dimensional image tensor.")

    if shape[1] == 3 and shape[2] == 112 and shape[3] == 112:
        layout = "NCHW"
    elif shape[1] == 112 and shape[2] == 112 and shape[3] == 3:
        layout = "NHWC"
    else:
        raise RuntimeError("Recognition model input must be 112x112 RGB with three channels.")

    detector = cv2.FaceDetectorYN.create(
        detector_path,
        "",
        (320, 320),
        0.85,
        0.3,
        5000,
    )
    return Runtime(
        session=session,
        detector=detector,
        input_name=model_input.name,
        input_layout=layout,
        model_name=model_name,
        model_version=model_version,
    )


@app.on_event("startup")
def startup() -> None:
    global runtime
    cv2.setNumThreads(2)
    runtime = _load_runtime()


def _decode_image(encoded: Any) -> np.ndarray:
    if not isinstance(encoded, str) or not encoded or len(encoded) > (MAX_IMAGE_BYTES * 4 // 3 + 16):
        raise HTTPException(status_code=413, detail="Invalid or oversized image payload.")

    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="image_base64 must be valid base64.") from None

    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 3 MB or smaller.")

    image_array = np.frombuffer(image_bytes, dtype=np.uint8)
    image = cv2.imdecode(image_array, cv2.IMREAD_COLOR)
    if image is None:
        raise HTTPException(status_code=415, detail="Unsupported or invalid image.")

    height, width = image.shape[:2]
    if width < 32 or height < 32 or width * height > MAX_IMAGE_PIXELS:
        raise HTTPException(status_code=413, detail="Image dimensions are outside the allowed range.")
    return image


def _align_face(image: np.ndarray, detector: cv2.FaceDetectorYN) -> tuple[np.ndarray, float]:
    height, width = image.shape[:2]
    detector.setInputSize((width, height))
    _, faces = detector.detect(image)

    if faces is None or len(faces) == 0:
        raise HTTPException(status_code=422, detail="No face was detected in the selected crop.")
    if len(faces) != 1:
        raise HTTPException(status_code=422, detail="Select a crop containing exactly one face.")

    face = faces[0]
    confidence = float(face[14])
    if not np.isfinite(confidence) or confidence < 0.85:
        raise HTTPException(status_code=422, detail="The selected face could not be detected reliably.")

    landmarks = np.asarray(face[4:14], dtype=np.float32).reshape(5, 2)
    transform, inliers = cv2.estimateAffinePartial2D(
        landmarks,
        ARCFACE_TEMPLATE,
        method=cv2.LMEDS,
    )
    if transform is None or not np.isfinite(transform).all():
        raise HTTPException(status_code=422, detail="Unable to align the selected face.")

    aligned = cv2.warpAffine(
        image,
        transform,
        (112, 112),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(0, 0, 0),
    )
    if aligned.shape != (112, 112, 3):
        raise HTTPException(status_code=422, detail="Unable to prepare the selected face.")
    return aligned, confidence


def _create_embedding(aligned_bgr: np.ndarray, current: Runtime) -> list[float]:
    rgb = cv2.cvtColor(aligned_bgr, cv2.COLOR_BGR2RGB).astype(np.float32)
    normalized = (rgb - 127.5) / 127.5
    tensor = normalized[None, ...]
    if current.input_layout == "NCHW":
        tensor = np.transpose(tensor, (0, 3, 1, 2))

    outputs = current.session.run(None, {current.input_name: tensor})
    if not outputs:
        raise HTTPException(status_code=502, detail="Recognition model returned no output.")

    embedding = np.asarray(outputs[0], dtype=np.float32).reshape(-1)
    if embedding.size != EMBEDDING_DIMENSIONS or not np.isfinite(embedding).all():
        raise HTTPException(status_code=502, detail="Recognition model returned an invalid embedding.")

    norm = float(np.linalg.norm(embedding))
    if not np.isfinite(norm) or norm < 1e-12:
        raise HTTPException(status_code=502, detail="Recognition model returned an empty embedding.")

    embedding = embedding / norm
    return [float(value) for value in embedding]


@app.get("/health")
def health() -> JSONResponse:
    if runtime is None:
        return JSONResponse(
            {"status": "starting"},
            status_code=503,
            headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
        )
    return JSONResponse(
        {
            "status": "ok",
            "provider": "phototheory-self-hosted",
            "embedding_dimensions": EMBEDDING_DIMENSIONS,
            "model": runtime.model_name,
            "model_version": runtime.model_version,
        },
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )


@app.post("/v1/face/embed")
async def embed_face(
    request: Request,
    authorization: str | None = Header(default=None),
) -> JSONResponse:
    expected_token = _required_env("FACE_PROVIDER_API_TOKEN")
    supplied_token = authorization.removeprefix("Bearer ").strip() if authorization else ""
    if not hmac.compare_digest(supplied_token, expected_token):
        raise HTTPException(status_code=401, detail="Unauthorized.")

    body_bytes = await request.body()
    if not body_bytes or len(body_bytes) > MAX_REQUEST_BYTES:
        raise HTTPException(status_code=413, detail="Request body is empty or too large.")

    try:
        import json
        payload = json.loads(body_bytes)
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(status_code=400, detail="Request body must be valid JSON.") from None

    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object.")
    if payload.get("embedding_dimensions") != EMBEDDING_DIMENSIONS:
        raise HTTPException(status_code=400, detail="Only 512-dimensional embeddings are supported.")
    if payload.get("mime_type") != "image/jpeg":
        raise HTTPException(status_code=415, detail="Only JPEG face crops are accepted.")
    if payload.get("model") != f"{_required_env('FACE_EMBEDDING_MODEL_NAME')}-{_required_env('FACE_EMBEDDING_MODEL_VERSION')}":
        raise HTTPException(status_code=409, detail="Requested model does not match the loaded model.")
    if payload.get("face_region") != {"x": 0, "y": 0, "width": 1, "height": 1}:
        raise HTTPException(status_code=400, detail="Provider accepts only the complete preselected face crop.")

    current = runtime
    if current is None:
        raise HTTPException(status_code=503, detail="Face provider is not ready.")

    image = await run_in_threadpool(_decode_image, payload.get("image_base64"))
    # Serialize access to the shared YuNet detector and ONNX session while keeping
    # the ASGI event loop responsive for health checks and request timeouts.
    async with inference_lock:
        aligned, detection_confidence = await run_in_threadpool(_align_face, image, current)
        embedding = await run_in_threadpool(_create_embedding, aligned, current)

    return JSONResponse(
        {
            "embedding": embedding,
            "quality_score": max(0.0, min(1.0, detection_confidence)),
        },
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )
