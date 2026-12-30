# PHOTOTHEORY self-hosted face embedding provider

This service implements the embedding endpoint used by the PHOTOTHEORY face-processing worker. It runs face alignment and embedding inference inside your own container host. It does not call a third-party inference API, write image crops to disk, retain uploaded images, or persist embeddings.

## Model choices and license files

The default configuration uses:

- **Recognition:** AuraFace-v1 glintr100.onnx, a 512-dimensional ArcFace-compatible recognition model published under Apache-2.0. The upstream model file SHA-256 is pinned in the download script.
- **Detection and alignment landmarks:** OpenCV Zoo YuNet face_detection_yunet_2023mar.onnx, distributed by OpenCV Zoo under MIT. Its SHA-256 is pinned in the download script.

The detector is used only to verify that the manually selected crop contains exactly one face and to obtain five landmarks for alignment. It does not scan the original gallery photo. The configured model version includes the recognition-weight revision, YuNet detector revision, and alignment/preprocessing revision. Increment it whenever any of those components changes; PHOTOTHEORY keeps embeddings from different model versions in separate groups.

The Apache-2.0 and MIT license files must be retained with the deployed model artifacts. Model-code licenses do not replace review of training-data provenance, local biometric/privacy law, customer contracts, and the intended population's accuracy. In particular, the YuNet model's training-data provenance has been raised upstream; obtain legal review before commercial production use. Do not treat a model-card license label as a complete legal assessment.

## Build the model directory

From this directory on a Linux host:

    bash scripts/download-models.sh

The script downloads the pinned model revisions and verifies both SHA-256 checksums. It exits if either file differs. The model files are deliberately not committed to Git or included in the container image.

Expected files:

- models/glintr100.onnx
- models/face_detection_yunet_2023mar.onnx

## Container image in GitHub Container Registry

The GitHub Actions workflow builds and tests this provider on pull requests. When a change is pushed to `main`, it publishes:

- `ghcr.io/phototheory/phototheory-face-provider:latest`
- `ghcr.io/phototheory/phototheory-face-provider:sha-<commit>`

The image contains the application and Python dependencies, but not the model weights. The host must download the model files above and mount the local `models` directory read-only.

The package may be private by default. If it is private, authenticate on the deployment host with a GitHub token that has `read:packages` permission. Do not put that token in this repository or in the provider's `.env` file. If you choose to make the package public, verify its visibility in the GitHub package settings first.

## Configure and run

Copy `.env.example` to `.env` and set:

- `FACE_PROVIDER_DOMAIN`: a public DNS hostname pointing to this host.
- `FACE_PROVIDER_API_TOKEN`: a long random secret. Use the same value for the app's `FACE_EMBEDDING_PROVIDER_TOKEN`.
- `FACE_EMBEDDING_MODEL_NAME`: keep `auraface-glintr100` unless changing the model.
- `FACE_EMBEDDING_MODEL_VERSION`: keep `94ee6ce-yunet-664c75e-align-v1` unless changing the model.

Generate a secret with:

    openssl rand -hex 32

Download and verify the model files, then start the service.

For local development:

    docker compose up -d --build
    docker compose ps
    docker compose logs --tail=100 face-provider

For a host using the published image:

    docker compose pull face-provider
    docker compose up -d --no-build
    docker compose ps
    docker compose logs --tail=100 face-provider

Caddy obtains and renews the HTTPS certificate. Ports 80 and 443 must be reachable, and the DNS hostname must point to this host. The inference container is not published directly to the host and is reachable only through the private Docker network.

Set these server-only variables in the PHOTOTHEORY application deployment:

    FACE_PROCESSING_WORKER_SECRET=<separate-long-random-secret>
    FACE_EMBEDDING_PROVIDER_URL=https://<FACE_PROVIDER_DOMAIN>/v1/face/embed
    FACE_EMBEDDING_PROVIDER_TOKEN=<same-value-as-FACE_PROVIDER_API_TOKEN>
    FACE_EMBEDDING_MODEL_NAME=auraface-glintr100
    FACE_EMBEDDING_MODEL_VERSION=94ee6ce-yunet-664c75e-align-v1

The worker secret and provider token are different secrets. Never use a `NEXT_PUBLIC_*` variable for either value. Configure the same worker secret in the GitHub Actions repository secret used by the scheduler.

## API contract

The service accepts the request shape sent by the PHOTOTHEORY worker:

    {
      "image_base64": "<base64 JPEG of the manually selected crop>",
      "mime_type": "image/jpeg",
      "face_region": { "x": 0, "y": 0, "width": 1, "height": 1 },
      "model": "auraface-glintr100-94ee6ce-yunet-664c75e-align-v1",
      "embedding_dimensions": 512
    }

It requires `Authorization: Bearer <FACE_PROVIDER_API_TOKEN>`. The crop is decoded in memory, checked for exactly one face, aligned using five landmarks, and passed to the recognition model. The response contains exactly 512 finite, L2-normalized values and a detector-confidence quality score. No source image, crop, or embedding is written to persistent storage.

The service rejects oversized requests, malformed base64, invalid images, multiple/no faces, model mismatches, invalid dimensions, and unauthorized requests. It disables access logs and API schema routes to reduce accidental data exposure.

## Operational requirements

- Use a dedicated host or private compute environment with restricted administrator access.
- Keep the model directory read-only and protect the `.env` file.
- Configure firewall rules so only HTTPS reaches Caddy; do not expose port 8080.
- Monitor container health, CPU/RAM, queue depth, latency and failure rates without logging image payloads or embeddings.
- Back up neither image payloads nor embeddings from this service. The application's database remains the only embedding store.
- Test the model against consented, representative South Asian wedding photographs and measure false grouping rates before client rollout.
- Set retention and withdrawal processes for embeddings in Supabase and document any provider-host retention. This service itself is stateless.
- Run a security review and obtain legal review for biometric processing before enabling real client galleries.

This container is an implementation component, not proof that PHOTOTHEORY's complete biometric feature is production-ready. Database migrations, deployment, HTTPS/DNS, secrets, representative accuracy evaluation, and end-to-end withdrawal tests must all be completed separately.
