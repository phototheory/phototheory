# PHOTOTHEORY AI Face Processing

## Scope

This first release is photographer-led and consent-gated. It does not run face detection across a gallery. A photographer must:

1. Record documented permission for a specific anonymous subject.
2. Select that active subject.
3. Select a gallery photo.
4. Draw a normalized rectangle around that person's face.
5. Queue the selected face for embedding and grouping.

The worker processes only the submitted region. It does not scan the rest of the image for additional people. Client selfie search is not part of this release.

## Required database functions

The application expects these Supabase functions to exist:

- \`create_face_embedding_job\`
- \`claim_face_search_job\`
- \`save_face_embedding_for_job\`
- \`withdraw_face_search_consent\`
- \`assign_face_embedding_to_group\` (provided in \`supabase/migrations/202612280001_assign_face_embeddings_to_groups.sql\`)

The first four functions were created and tested manually in the PHOTOTHEORY Supabase project during development. Their SQL definitions must also be placed in version-controlled migrations before this feature is deployed to another Supabase project. Do not assume this repository migration recreates those four functions.

Run the new grouping migration in Supabase SQL Editor before enabling the worker. It uses the existing \`extensions.vector(512)\` embedding column and pgvector cosine-distance operator.

## Worker environment

Configure these server-only environment variables in the deployment environment:

- \`FACE_PROCESSING_WORKER_SECRET\`: a long random secret used by the scheduler to call the worker.
- \`FACE_EMBEDDING_PROVIDER_URL\`: HTTPS URL of a trusted embedding service.
- \`FACE_EMBEDDING_PROVIDER_TOKEN\`: bearer token for that service.
- \`FACE_EMBEDDING_MODEL_NAME\`: model identifier stored with embeddings. Defaults to \`insightface\`.
- \`FACE_EMBEDDING_MODEL_VERSION\`: model version stored with embeddings. Defaults to \`buffalo_l\`.

Never expose these values through \`NEXT_PUBLIC_*\` variables or client-side code.

## Embedding provider contract

The provider URL must accept an authenticated JSON POST:

\`\`\`json
{
  "image_base64": "<base64 encoded cropped face region>",
  "mime_type": "image/jpeg",
  "face_region": {
    "x": 0.25,
    "y": 0.18,
    "width": 0.2,
    "height": 0.25
  },
  "model": "insightface-buffalo_l",
  "embedding_dimensions": 512
}
\`\`\`

The worker applies the photographer-selected normalized rectangle to the oriented source image, resizes the crop to fit within 1024 × 1024 pixels, and sends only that crop. In the provider request, face_region is the full crop (0, 0, 1, 1). The provider must not attempt to identify other people or retain the crop, and must return a response no larger than 64 KB:

\`\`\`json
{
  "embedding": [0.01, -0.02],
  "quality_score": 0.94
}
\`\`\`

The real \`embedding\` array must contain exactly 512 finite numbers. The example is abbreviated and is not a valid production response. \`quality_score\` is optional and must be between 0 and 1.

The provider/model must be approved for commercial biometric processing, data residency, retention and deletion requirements before use. Do not deploy a research-only pretrained model in a commercial service without the required license. The provider must not retain source photos or embeddings beyond the contracted processing purpose.

## Triggering the worker

Before claiming a job, the worker recovers jobs left in `processing` for more than three minutes. Jobs with withdrawn or expired consent are cancelled; jobs that exhausted their attempts are marked failed; other abandoned jobs are returned to the queue. The worker processes one job per request:

\`POST /api/internal/face-processing/worker\`

Send:

\`Authorization: Bearer <FACE_PROCESSING_WORKER_SECRET>\`

Call it from a trusted scheduler or queue runner, not from a public browser. A scheduler should invoke it repeatedly while queued jobs exist, with a sensible interval and concurrency limit. Start with one concurrent worker until the Supabase claim and provider throughput have been load-tested.

## Security behavior

- Studio membership and role checks protect dashboard APIs.
- Service-role access is used only in server routes after authorization or in the secret-protected worker.
- Face processing jobs require a consent ID and a manually selected region.
- Consent status and expiry are checked before provider invocation and again by the database save/group functions.
- Withdrawal invokes the database cleanup RPC, which cancels queued jobs and removes embeddings linked to that consent. The worker rechecks consent before retrying.
- The grouping RPC compares only embeddings belonging to the exact same consent record, with active, unexpired consent and the same model name/version. Face groups are structurally linked to that consent record.
- Grouping is similarity-based and can make mistakes. Photographer review is required before exposing groups to clients.

## Operational limitations before production

1. Apply and verify the grouping migration in Supabase.
2. Configure a commercially licensed 512-dimensional provider and test its exact response contract.
3. Configure the worker secret and a trusted scheduler.
4. Apply the core-RPC migration and verify all four function definitions and service-role-only execute grants.
5. Run TypeScript, unit, integration and concurrency tests against a non-production Supabase project.
6. Test withdrawal while a provider request is running, expiry, retry idempotency, duplicate selections, cross-studio access and storage deletion.
7. Confirm provider-side deletion/retention and legal consent requirements for each jurisdiction.

This feature is not production-enabled merely because the code is deployed. It is disabled until all required server environment variables and database functions are configured.
