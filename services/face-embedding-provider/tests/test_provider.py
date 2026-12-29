import base64
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import cv2
import numpy as np
from fastapi import HTTPException

import app


class FakeSession:
    def __init__(self, output):
        self.output = output
        self.last_tensor = None

    def run(self, _outputs, inputs):
        self.last_tensor = next(iter(inputs.values()))
        return [self.output]


class ProviderUnitTests(unittest.TestCase):
    def test_decode_valid_jpeg(self):
        ok, encoded = cv2.imencode(".jpg", np.full((128, 128, 3), 127, dtype=np.uint8))
        self.assertTrue(ok)
        image = app._decode_image(base64.b64encode(encoded.tobytes()).decode("ascii"))
        self.assertEqual(image.shape, (128, 128, 3))

    def test_decode_rejects_invalid_base64(self):
        with self.assertRaises(HTTPException) as raised:
            app._decode_image("not base64!")
        self.assertEqual(raised.exception.status_code, 400)

    def test_decode_rejects_oversized_base64_field(self):
        with self.assertRaises(HTTPException) as raised:
            app._decode_image("A" * (app.MAX_IMAGE_BYTES * 2))
        self.assertEqual(raised.exception.status_code, 413)

    def test_embedding_is_512_dimensions_and_l2_normalized(self):
        session = FakeSession(np.arange(1, 513, dtype=np.float32).reshape(1, 512))
        current = SimpleNamespace(
            session=session,
            input_name="input",
            input_layout="NCHW",
        )
        image = np.full((112, 112, 3), 128, dtype=np.uint8)
        embedding = app._create_embedding(image, current)

        self.assertEqual(len(embedding), 512)
        self.assertTrue(np.isfinite(embedding).all())
        self.assertAlmostEqual(float(np.linalg.norm(embedding)), 1.0, places=5)
        self.assertEqual(session.last_tensor.shape, (1, 3, 112, 112))

    def test_embedding_rejects_wrong_model_output_dimensions(self):
        current = SimpleNamespace(
            session=FakeSession(np.ones((1, 256), dtype=np.float32)),
            input_name="input",
            input_layout="NHWC",
        )
        with self.assertRaises(HTTPException) as raised:
            app._create_embedding(np.zeros((112, 112, 3), dtype=np.uint8), current)
        self.assertEqual(raised.exception.status_code, 502)

    def test_alignment_accepts_exactly_one_confident_face(self):
        class SingleFaceDetector:
            def setInputSize(self, _size):
                pass

            def detect(self, _image):
                face = np.zeros((1, 15), dtype=np.float32)
                face[0, 4:14] = app.ARCFACE_TEMPLATE.reshape(-1)
                face[0, 14] = 0.99
                return 1, face

        aligned, confidence = app._align_face(
            np.full((160, 160, 3), 127, dtype=np.uint8),
            SingleFaceDetector(),
        )
        self.assertEqual(aligned.shape, (112, 112, 3))
        self.assertAlmostEqual(confidence, 0.99, places=5)

    def test_alignment_rejects_multiple_faces(self):
        class MultipleFaceDetector:
            def setInputSize(self, _size):
                pass

            def detect(self, _image):
                return 2, np.zeros((2, 15), dtype=np.float32)

        with self.assertRaises(HTTPException) as raised:
            app._align_face(np.zeros((160, 160, 3), dtype=np.uint8), MultipleFaceDetector())
        self.assertEqual(raised.exception.status_code, 422)

    def test_alignment_rejects_no_face(self):
        class EmptyFaceDetector:
            def setInputSize(self, _size):
                pass

            def detect(self, _image):
                return 0, None

        with self.assertRaises(HTTPException) as raised:
            app._align_face(np.zeros((160, 160, 3), dtype=np.uint8), EmptyFaceDetector())
        self.assertEqual(raised.exception.status_code, 422)


if __name__ == "__main__":
    unittest.main()
