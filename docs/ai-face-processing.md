# PHOTOTHEORY AI Face Processing

## Scope

This first release is photographer-led and consent-gated. It does not run face detection across a gallery. A photographer must:

1. Create an anonymous subject record.
2. Upload documented permission evidence (private PDF, JPEG, or PNG, up to 10 MiB).
3. Record the permission method and optional expiry date. The API refuses to grant consent without an attached evidence file.
4. Select that active subject.
5. Select a gallery photo.
6. Draw a normalized rectangle around that person's face.
7. Queue the selected face for embedding and grouping.

Consent evidence is stored in the private `private-documents` bucket under a studio/gallery/subject-scoped key. It is not exposed in consent-list responses. An authenticated, role-checked route issues a 60-second download URL. Evidence remains available as an audit record after withdrawal.

The worker processes only the submitted region. It does not scan the rest of the image for additional people. Client selfie search is not part of this release.

## Required database functions

The application expects these Supabase functions to exist:

- \`create_face_embedding_job\`
- \`claim_face_search_job\`
- \`save_face_embedding_for_job\`
- \`complete_face_embedding_job\`
- \`recover_stale_face_search_jobs\`
- \`withdraw_face_search_consent\`
- \`retry_face_embedding_job\` (provided in migration 006)
- \`set_face_group_review_status\` (provided in migration 007)
- \`remove_selected_face_embedding\` (provided in migration 008)
- \`expire_face_search_consents\` (provided in migration 010)
- \`assign_face_embedding_to_group\` (provided in \`supabase/migrations/202612280001_assign_face_embeddings_to_groups.sql\`)

The four core functions are version-controlled in \`supabase/migrations/202612280002_add_face_processing_core_rpcs.sql\`. The consent-isolated grouping functions and stale-job recovery are in \`supabase/migrations/202612280001_assign_face_embeddings_to_groups.sql\`. Migration \`202612280003_harden_face_withdrawal_concurrency.sql\` serializes grouping and withdrawal on the consent row and cancels queued and processing jobs. Migration \`202612280004_limit_claims_to_supported_face_jobs.sql\` limits the current claim RPC to \`generate_embeddings\`, the only job type implemented by this worker. Migration \`202612290002_add_safe_face_job_retry.sql\` adds a consent-locked manual retry function with a limit of three manual retries per failed job. Migration \`202612290003_add_face_group_review_state.sql\` adds explicit photographer review state and a consent-serialized review RPC. Migration \`202612290004_remove_selected_face_embedding.sql\` adds consent-locked removal of an individual selected face, recalculates its group, and returns changed groups to review. Migration \`202612290005_allow_reprocessing_removed_face.sql\` allows the same region to be queued again after its prior embedding has been explicitly removed. Migration \`202612290006_expire_face_consent_cleanup.sql\` marks expired consent records as expired, cancels their jobs, and deletes their biometric embeddings and empty groups while retaining the documented evidence file. Migration \`202612290007_reset_face_group_review_on_new_member.sql\` resets review to \`needs_review\` and recalculates the representative photo whenever a new embedding is added to a group.

Migration `202612290001_add_face_consent_evidence.sql` adds private evidence metadata and constraints to consent records. Apply it after migrations 001 through 004. It requires the `private-documents` storage bucket to exist.

These are feature migrations, not a complete Supabase database bootstrap. They require the PHOTOTHEORY base schema, face-processing tables, composite keys, indexes, the \`extensions.vector(512)\` embedding column, and pgvector extension to exist first. The repository does not yet contain a complete migration history for every application table and policy, so these feature migrations cannot initialize an empty Supabase project.

For the existing development project, if migrations 001 through 004 have already been applied, apply migrations 005 through 011 next, in timestamp order. Verify the consent evidence columns and constraint, the retry and review RPC permissions, the selected-face removal RPC, the updated job-creation function, the expiry cleanup RPC, and the grouping review-reset function. For a new project, first provision the complete base schema and required extensions, then apply feature migrations 001 through 011 in timestamp order.

## Worker environment

Configure these server-only environment variables in the deployment environment:

- \`FACE_PROCESSING_WORKER_SECRET\`: a long random secret used by the scheduler to call the worker.
- \`FACE_EMBEDDING_PROVIDER_URL\`: HTTPS URL of a trusted embedding service.
- \`FACE_EMBEDDING_PROVIDER_TOKEN\`: bearer token for that service.
- \`FACE_EMBEDDING_MODEL_NAME\`: explicit, commercially approved model identifier stored with embeddings. Required.
- \`FACE_EMBEDDING_MODEL_VERSION\`: explicit model version stored with embeddings. Required.

The repository now includes a self-hosted provider in `services/face-embedding-provider`. Its default recognition model is AuraFace-v1 glintr100 (512D, Apache-2.0 model license) and its face alignment detector is YuNet (MIT model license). The container accepts only the already-selected face crop, aligns one detected face, returns a normalized 512D embedding, and does not persist images or embeddings. Model files are downloaded separately with SHA-256 verification and are never committed to Git. Read the provider README before deploying it. Its default model identity is `auraface-glintr100` with version `94ee6ce-yunet-664c75e-align-v1`; that version records the recognition weights, detector weights, and alignment pipeline together. Change the version whenever any of those components or preprocessing steps changes so incompatible embeddings are never grouped.

The AuraFace model card describes commercial-use intent and notes that demographic coverage can vary. YuNet's model files are published under MIT, but its training-data provenance has been questioned upstream. Obtain legal review of model and training-data terms, applicable biometric/privacy law, and commercial use before enabling client processing. Test false-match and false-non-match rates using consented photographs representative of the intended customer population.

The dashboard checks server-side readiness without exposing secrets, and the job-creation API returns HTTP 503 until the worker secret, HTTPS provider URL, provider token, model name and model version are all configured. This prevents jobs from accumulating in a queue that cannot be processed.

Never expose these values through \`NEXT_PUBLIC_*\` variables or client-side code.

## Embedding provider contract

The provider URL must accept an authenticated JSON POST. The worker sends the manually selected, server-side crop as a base64 JPEG; it does not send the original full photograph. Because the crop itself is the selected face region, the provider request uses normalized coordinates `{ "x": 0, "y": 0, "width": 1, "height": 1 }`:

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
  "model": "<approved-model>-<version>",
  "embedding_dimensions": 512
}
\`\`\`

The worker applies the photographer-selected normalized rectangle to the oriented source image, resizes the crop to fit within 1024 × 1024 pixels, and sends only that crop. The response body is read as a stream with a hard 64 KB byte limit. In the provider request, face_region is the full crop (0, 0, 1, 1). The provider must not attempt to identify other people or retain the crop, and must return a response no larger than 64 KB:

\`\`\`json
{
  "embedding": ["<exactly 512 finite numeric values>"],
  "quality_score": 0.94
}
\`\`\`

The real \`embedding\` array must contain exactly 512 finite numbers. The example is abbreviated and is not a valid production response. \`quality_score\` is optional and must be between 0 and 1.

The provider/model must be approved for commercial biometric processing, data residency, retention and deletion requirements before use. Do not deploy a research-only pretrained model in a commercial service without the required license. The provider must not retain source photos or embeddings beyond the contracted processing purpose.

## Triggering the worker

Before claiming a job, the worker recovers jobs left in `processing` for more than three minutes. Jobs with withdrawn or expired consent are cancelled; jobs that exhausted their attempts are marked failed; other abandoned jobs are returned to the queue. The worker runs expired-consent cleanup before checking provider configuration, so expired biometric embeddings are purged even when the embedding provider is not yet configured. Expiry cleanup cancels queued and processing jobs, deletes embeddings and empty groups, and retains the private evidence file as the consent audit record. The worker processes one job per request:

\`POST /api/internal/face-processing/worker\`

Send:

\`Authorization: Bearer <FACE_PROCESSING_WORKER_SECRET>\`

The current claim RPC only claims \`generate_embeddings\` jobs. Other job types, including \`delete_subject_data\`, remain queued until a dedicated worker and deletion workflow are implemented. Do not interpret a queued deletion job as completed deletion. Call the worker from a trusted scheduler or queue runner, not from a public browser. The repository includes `.github/workflows/face-processing-worker.yml`: after that workflow is merged into the default branch, GitHub Actions invokes the worker every five minutes and can process up to four jobs per run. It can also be started manually with `workflow_dispatch`. Configure the repository variable `PHOTOTHEORY_APP_URL` and repository secret `FACE_PROCESSING_WORKER_SECRET`; the same worker secret must be set in the application server environment. If either GitHub setting is missing, the workflow safely skips. Start with this single-concurrency scheduler until the Supabase claim and provider throughput have been load-tested.

## Security behavior

- Studio membership and role checks protect dashboard APIs.
- Service-role access is used only in server routes after authorization or in the secret-protected worker.
- Face processing jobs require a consent ID and a manually selected region.
- Consent status and expiry are checked before provider invocation and again by the database save/group functions.
- Withdrawal invokes the database cleanup RPC, which cancels queued and processing jobs and removes embeddings linked to that consent. The scheduled worker also expires grants whose expiry time has passed, cancels their jobs, and removes their biometric embeddings and empty groups while retaining consent evidence. The worker rechecks consent before retrying. An already in-flight provider request cannot be remotely recalled, but its database save/group operations are rejected after withdrawal commits.
- The grouping RPC compares only embeddings belonging to the exact same consent record, with active, unexpired consent and the same model name/version. Face groups are structurally linked to that consent record. New groups begin in `needs_review`; an authorized photographer can mark a group reviewed or return it to review. The review RPC locks the same consent row as withdrawal, and groups with expired or withdrawn consent are not returned by the dashboard API.
- Grouping is similarity-based and can make mistakes. Photographer review is required before exposing groups to clients.

## Non-production acceptance test checklist

Run these checks only in a dedicated non-production studio and gallery with test photos and test consent evidence.

1. **Consent evidence:** create an anonymous subject, upload a valid PDF/JPEG/PNG, verify the private evidence download is restricted to authorized studio roles, and confirm invalid MIME types, mismatched file signatures, multiple files, and files over 10 MiB are rejected.
2. **Grant and expiry:** verify consent cannot be granted without evidence, pending records cannot process faces, expired dates are rejected, and an active grant appears in the face-processing subject selector.
3. **Manual selection:** verify no job is created without an active consent, ready gallery photo, and valid normalized rectangle. Confirm the selected rectangle is the only image region sent to the provider.
4. **Worker authorization:** verify missing/incorrect worker secrets are rejected, non-HTTPS provider URLs are rejected, and provider responses with invalid JSON, more than 64 KiB, non-finite values, or an embedding dimension other than 512 are rejected.
5. **Grouping and review:** process several manually selected faces for the same consenting subject, verify grouping never crosses consent records or model versions, and confirm new groups begin in `needs_review`. Mark a group reviewed, then add another matching face and verify it returns to `needs_review` and its representative photo is recalculated.
6. **Correction:** remove one selected face, verify its embedding is deleted, group count and representative photo are recalculated, and the group returns to `needs_review`. Select the same region again and verify a new job can be created.
7. **Manual retry:** force a job to fail, retry it, verify the retry count is capped at three, and confirm retry is rejected after consent expiry or withdrawal.
8. **Withdrawal race:** withdraw consent while a job is queued and while a provider request is in flight. Verify jobs are cancelled, embeddings and empty groups are removed, and no later save/group operation succeeds.
9. **Expiry cleanup:** set a short expiry, wait until it passes, invoke the scheduled worker, and verify the consent becomes `expired`, queued/processing jobs are cancelled, embeddings and empty groups are deleted, and the evidence audit file remains private.
10. **Isolation:** attempt all consent, evidence, job, review, retry, and selected-face removal operations from a different studio and from viewer/editor roles. Verify no cross-studio data is returned or changed and unauthorized writes are denied.
11. **Scheduler:** verify the GitHub Actions workflow safely skips when its URL/secret settings are absent, performs expiry cleanup when provider configuration is absent, and drains no more than four jobs per scheduled run.

Record the expected and actual result for each check before enabling the feature for real client galleries.

## Operational limitations before production

1. Apply and verify the grouping migration in Supabase.
2. Configure a commercially licensed 512-dimensional provider and test its exact response contract.
3. Configure the worker secret and a trusted scheduler.
4. Apply the core-RPC, retry, group-review, selected-face removal, reprocessing, consent-expiry, and group review-reset migrations. Verify their function definitions and service-role-only execute grants.
5. Run TypeScript, unit, integration and concurrency tests against a non-production Supabase project.
6. Test withdrawal while a provider request is running, expiry, retry idempotency, duplicate selections, cross-studio access and storage deletion.
7. Confirm provider-side deletion/retention and legal consent requirements for each jurisdiction.

This feature is not production-enabled merely because the code is deployed. It is disabled until all required server environment variables and database functions are configured.
