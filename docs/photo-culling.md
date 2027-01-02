# PHOTOTHEORY Photo Culling Assistant

## Scope

The first version is a photographer-controlled technical photo review tool. The dashboard enqueues selected photos as individual jobs. A protected server-side worker analyzes each original and stores metrics for later review.

It currently provides:

- A sharpness estimate based on grayscale Laplacian variance.
- An exposure estimate based on average luminance and clipped highlights/shadows.
- A resolution score based on the shorter image edge.
- A combined technical quality score.
- Exact duplicate detection using SHA-256.
- Possible near-duplicate suggestions using a 64-bit difference hash.
- Photographer decisions: undecided, keep, or reject.

This is a deterministic image-processing heuristic using the existing Sharp dependency. It is not a trained AI model, and scores are not yet calibrated against a representative professional photography dataset. Scores must be treated as review hints, not objective judgments of artistic quality.

## Privacy and safety

- The enqueue route authenticates the user, verifies active membership and the exact gallery/photo scope, then calls a service-role-only database RPC. The worker independently verifies the gallery, photo, storage path, file format and file size before reading a private original. The service-role key is never sent to the browser.
- Each photo is processed as a separate queue job. The claim RPC uses row locking with `SKIP LOCKED`, preventing two workers from claiming the same queued job. Stale processing leases are recovered after 15 minutes. Jobs have at most three attempts.
- The internal worker requires the `FACE_PROCESSING_WORKER_SECRET` bearer token and processes one photo per request. The GitHub Actions scheduler invokes it up to four times per run.
- The feature does not call an external image-analysis provider.
- It does not perform face detection, face recognition, emotion analysis, or closed-eye detection.
- It does not delete, move, or alter original photos.
- Results are scoped to one gallery and studio.
- Only active studio owners, admins, and photographers can start analysis or change decisions. Active studio members can view results.
- Each request is limited to four selected photos. Each source image is limited to 25 MB and 80 megapixels.
- Analysis is rate-limited per authenticated studio member and client IP to six requests per minute and 60 requests per hour. If the database rate-limit check is unavailable, analysis fails closed.
- Culling result reads are paginated in 500-row pages so galleries with more than 2,000 analyzed photos are not silently truncated.
- Analysis is asynchronous. The dashboard polls the status of its queued jobs and refreshes results after completion.

## Database setup

Apply this migration to the Supabase project before opening the culling workspace:

`supabase/migrations/202612300001_add_photo_culling_results.sql`
`supabase/migrations/202701020001_add_photo_culling_job_queue.sql`

Apply both migrations in order. The first creates `public.photo_culling_results`; the second creates `public.photo_culling_jobs`, RLS, the enqueue/claim/recovery RPCs and service-role-only execution grants. The queue migration does not modify original photo records or storage buckets.

## Using the feature

1. Open a gallery in the studio dashboard.
2. Choose **PHOTO CULLING**.
3. Select up to four photos.
4. Choose **ANALYZE SELECTED**. Jobs are queued rather than processed in the browser request.
5. Keep the gallery workspace open to see queued/processing status. The background worker runs on the GitHub Actions schedule after the workflow is enabled.
6. Review the quality score, component scores, flags, and duplicate suggestion after the jobs complete.
7. Mark each analyzed photo **KEEP**, **REJECT**, or **RESET**.

A duplicate suggestion means the perceptual hash distance is at most four bits, or the original file hashes match exactly. Similar-looking images can be incorrectly grouped; inspect the photos before making a decision.

## Validation

Run:

```powershell
npm.cmd test
npx.cmd tsc --noEmit
npm.cmd run build
```

The culling metrics and thresholds are an initial baseline. Before production use, test with a diverse set of real wedding, portrait, event, low-light, and intentionally artistic photographs. Tune thresholds from measured results, not assumptions.

## Worker configuration

The GitHub Actions workflow is `.github/workflows/photo-culling-worker.yml`. It uses the existing repository variable `PHOTOTHEORY_APP_URL` and secret `FACE_PROCESSING_WORKER_SECRET`. The secret must also be configured in the PHOTOTHEORY application environment. Scheduled workflows run from the repository's default branch, so this scheduler will not run automatically while it exists only on an unmerged feature branch. Use workflow dispatch on the feature branch for controlled testing, or enable the schedule after the reviewed changes are merged to `main`.

The queue migration must be applied to Supabase before enqueueing jobs. Until the migration is applied and a worker invocation is successful, queued processing is not operational.

## Not included yet

- Closed-eye or facial-expression analysis.
- Subject-aware focus and motion-blur classification.
- RAW and HEIC support.
- Automatic whole-gallery scans.
- Automatic deletion or bulk rejection.
- Production-calibrated quality thresholds.
