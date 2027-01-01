# PHOTOTHEORY Photo Culling Assistant

## Scope

The first version is a photographer-controlled technical photo review tool. It analyzes selected gallery originals on the application server and stores metrics for later review.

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

- Analysis runs inside the PHOTOTHEORY application server. The route authenticates the user, verifies active membership and the selected photo's exact studio/gallery scope, validates the gallery-prefixed storage key, and only then uses the server-only admin client to read the private original. The service-role key is never sent to the browser.
- The feature does not call an external image-analysis provider.
- It does not perform face detection, face recognition, emotion analysis, or closed-eye detection.
- It does not delete, move, or alter original photos.
- Results are scoped to one gallery and studio.
- Only active studio owners, admins, and photographers can start analysis or change decisions. Active studio members can view results.
- Each request is limited to four selected photos. Each source image is limited to 25 MB and 80 megapixels.
- Analysis is rate-limited per authenticated studio member and client IP to six requests per minute and 60 requests per hour. If the database rate-limit check is unavailable, analysis fails closed.
- Culling result reads are paginated in 500-row pages so galleries with more than 2,000 analyzed photos are not silently truncated.

## Database setup

Apply this migration to the Supabase project before opening the culling workspace:

`supabase/migrations/202612300001_add_photo_culling_results.sql`

The migration creates `public.photo_culling_results`, enables RLS, and adds active-studio membership policies. It does not modify existing photo records or storage buckets.

## Using the feature

1. Open a gallery in the studio dashboard.
2. Choose **PHOTO CULLING**.
3. Select up to four photos.
4. Choose **ANALYZE SELECTED**.
5. Review the quality score, component scores, flags, and duplicate suggestion.
6. Mark each analyzed photo **KEEP**, **REJECT**, or **RESET**.

A duplicate suggestion means the perceptual hash distance is at most four bits, or the original file hashes match exactly. Similar-looking images can be incorrectly grouped; inspect the photos before making a decision.

## Validation

Run:

```powershell
npm.cmd test
npx.cmd tsc --noEmit
npm.cmd run build
```

The culling metrics and thresholds are an initial baseline. Before production use, test with a diverse set of real wedding, portrait, event, low-light, and intentionally artistic photographs. Tune thresholds from measured results, not assumptions.

## Not included yet

- Closed-eye or facial-expression analysis.
- Subject-aware focus and motion-blur classification.
- RAW and HEIC support.
- Background queue processing and automatic whole-gallery scans.
- Automatic deletion or bulk rejection.
- Production-calibrated quality thresholds.
