# PHOTOTHEORY Project Progress

Last reviewed: 2026-12-25

## Current phase

**Product development — Phase 1 core management, with existing Phase 2 gallery work in progress.** Client, project, project-task, and notification list pagination; per-client project history; bounded client/project selectors; task overdue indicators and deadline filters; client archive/filter; task and event assignment; a read-only team directory; dashboard upcoming schedule; byte-level bulk upload progress; persistent photo ordering for galleries up to 100 photos; paginated studio/client gallery views; gallery share protection visibility; refresh-on-error handling for public and studio preview URLs; guarded photo deletion; and in-flight project/client lifecycle updates are implemented using existing fields and APIs. Invitations, role changes, and reliable event reminder delivery remain incomplete pending deployed schema/policy or background-job verification. Cross-studio isolation is still not verified.

### Current priority update — 2026-12-25

Product work now takes priority: continue existing core management and gallery workflows using existing structures. The earlier live RLS and cross-studio verification remains pending; this priority change does not mark it as passed.

## Continuation notes

- This is the existing application. Keep its current architecture and all existing working features.
- The working tree had pre-existing modified and untracked files at review time. Do not reset, clean, or replace them.
- Supabase schema, RLS, and storage policies were not changed.
- Never use the service-role client to claim that user-level RLS isolation passed.
- Never test writes/deletes against real studio data. Use disposable data only after confirming it is disposable.
- No passwords, cookies, tokens, API keys, or other secret values were recorded here.

## Existing implementation inventory

Implemented in the repository, but not all workflows have been verified end to end:

- Supabase SSR client, session proxy, auth pages, and a server-only admin client.
- Studio dashboard and activity endpoints.
- Client and project workspaces and APIs.
- Gallery workspace, cover, comments, shares, activity, and client-facing share routes.
- Photo upload, Sharp-based preview/thumbnail generation, signed previews, and original-photo download through permitted public shares.
- Calendar, project schedules/tasks/events, and notifications.
- Public share expiry/revocation/status checks, password sessions, permission checks, and rate-limit calls.

Not present or not established by this repository review:

- Database migrations, RLS policy definitions, storage policy definitions, or database setup docs.
- An external test framework or integration/end-to-end test suite; a small Node built-in unit-test script was added during this continuation.
- `.env.example`, deployment guide, backup/recovery guide, or a maintained progress tracker before this file.
- Dedicated billing, invoicing, expense, subscription, and client portal implementations.
- HEIC/TIFF/RAW upload support; current upload processing accepts JPEG, PNG, and WebP.

## Previous production-readiness work

Prior session notes record these completed changes:

- Replaced the Google Fonts build dependency with local/system font handling.
- Moved request-time work behind Suspense boundaries on gallery, calendar, client, and project pages for Next.js Cache Components.
- Handled the calendar prerender interruption path without suppressing it.
- Added Suspense handling around public share token and update-password request-time data.
- The production build passed after those fixes.

## Current validation

| Check | Result |
| --- | --- |
| `npx.cmd tsc --noEmit` | Passed on 2026-12-25 after client/project/task/notification pagination, history, and task deadline updates. |
| `npm.cmd run build` | Passed on 2026-12-25 after client/project/task/notification pagination, history, and task deadline updates. Next.js 16.5.3 generated all 27 static pages without build errors. |
| `npm.cmd test` | Passed: 24 built-in Node unit tests, including membership helper mocks, client archive, assignment directory and scope, upcoming-task filtering, task deadline boundaries, upload progress and MIME checks, photo ordering and pagination, gallery share request validation and safe summaries, malformed public payload shape checks, comment/client/project pagination, and client filter validation. Tests do not exercise live RLS, route behavior, or Storage. Node emitted a non-failing module-type performance warning. |
| ESLint on current changed files | Passed on notification, task, project, client, gallery, helper, and test files changed in the current batches with no errors or warnings. The previous full project lint still has 25 errors and 12 warnings outside the verified changed-file scope. |
| Full project lint (previous full run) | Failed: 25 errors and 12 warnings, including unescaped apostrophes and React hook effect/set-state violations. |
| Cross-studio authenticated tests | Not run; browser access host is unavailable. RLS and direct Storage access remain pending. |
| `git diff --check` | Passed after studio gallery photo pagination changes with no whitespace errors; Git printed existing LF/CRLF notices for pre-existing modified files. |

## Phase roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Repository audit and project continuation | Initial audit complete; this tracker created; feature inventory remains provisional |
| 2 | Two-way authenticated studio isolation verification | In progress; code reviewed, real-session tests blocked |
| 3 | Fix confirmed security vulnerabilities | Not started; wait for phase 2 and policy verification |
| 4 | Authentication and studio management | Implemented in part; authorization and workflow verification pending |
| 5 | Projects, clients, teams, tasks, calendar | Projects/clients/tasks/calendar code exists; team management and end-to-end verification pending |
| 6 | Photo upload, processing, and gallery workflows | JPEG/PNG/WebP upload and core gallery flows exist; broad workflow and scale verification pending |
| 7 | Secure sharing and client gallery delivery | Share flows exist; permission, expiry, revocation, and download verification pending |
| 8 | Photo organization and advanced workflow | Not established; inspect for tags, albums, metadata search, and large-gallery handling |
| 9 | AI face discovery and photo search | Not implemented in the audited repository |
| 10 | AI-assisted culling and photo assistant | Not implemented in the audited repository |
| 11 | Client portal and communication | Share-based client gallery exists; full client portal/email integration not established |
| 12 | Quotations, bookings, invoices, and expenses | Not implemented in the audited repository |
| 13 | Automation and analytics | Activity/analytics-related code exists; durable jobs and complete analytics not verified |
| 14 | Subscription and billing infrastructure | Not implemented in the audited repository |
| 15 | Settings, integrations, and administration | Partial; read-only active team directory added; invitations and role changes not established |
| 16 | Performance optimization | Pending; current APIs include bounded result caps, but several endpoints need pagination/performance review |
| 17 | Automated testing and security regression testing | Thirteen built-in unit tests cover membership/role, client status, assignments, and upload validation logic; route integration and live security regression coverage remain pending |
| 18 | Documentation and production deployment preparation | README is still generic; deployment and external configuration remain unverified |

## API method inventory and access rules

These are the HTTP methods actually exported by the current App Router handlers. Next.js supplies `405 Method Not Allowed` for other methods.

| Route | Supported methods | Access rule |
| --- | --- | --- |
| `/api/clients` | `GET`, `POST` | Active membership in requested studio; create requires owner/admin/photographer |
| `/api/clients/[clientId]` | `GET`, `PATCH`, `DELETE` | Active membership; archive/restore and delete require owner/admin; other client edits allow owner/admin/photographer; resource query is scoped to studio |
| `/api/projects` | `GET`, `POST` | Active membership in requested studio; create requires owner/admin/photographer |
| `/api/projects/[projectId]` | `GET`, `PATCH`, `DELETE` | Active membership; delete requires owner/admin; resource query is scoped to studio |
| `/api/galleries` | `GET`, `POST` | Active membership in requested studio; write roles are checked |
| `/api/galleries/[galleryId]` | `PATCH`, `DELETE` | Resource-derived studio membership; edit and archive role checks |
| `/api/galleries/[galleryId]/photos` | `GET` | Active membership derived from gallery record |
| `/api/galleries/[galleryId]/cover` | `GET`, `PUT`, `DELETE` | Active membership; mutations require owner/admin/photographer |
| `/api/galleries/[galleryId]/shares` | `GET`, `POST`, `DELETE` | Active membership; owner/admin/photographer |
| `/api/galleries/[galleryId]/comments` | `GET`, `DELETE` | Active membership; owner/admin comment moderation |
| `/api/galleries/[galleryId]/activity` | `GET` | Active membership and activity role check |
| `/api/galleries/[galleryId]/activity/export` | `GET` | Active membership and activity role check |
| `/api/galleries/[galleryId]/clients` | `GET` | Active membership and owner/admin/photographer role |
| `/api/galleries/[galleryId]/clients/client[Id]/projects` | `GET` | Gallery record determines studio; active membership; client/projects scoped to that studio |
| `/api/photos/upload` | `POST` | Authenticated active owner/admin/photographer; gallery must belong to that studio |
| `/api/photos/[photoId]` | `DELETE` | Photo record determines studio; active owner/admin only |
| `/api/photos/[photoId]/signed-url` | `GET` | Photo record determines studio; any active member may view a ready preview |
| `/api/studios/[studioId]/members` | `GET` | Active membership; only owner/admin/photographer may retrieve active member IDs, roles, and available full names for assignment controls |
| `/api/projects/[projectId]/events` | `GET`, `POST` | Active project-studio membership; writes require owner/admin/photographer; assigned users must be active members of the same studio |
| `/api/projects/[projectId]/events/[eventId]` | `PATCH`, `DELETE` | Active project-studio membership; write/delete roles checked; assigned users must be active same-studio members |
| `/api/projects/[projectId]/schedule` | `GET`, `POST` | Active project-studio membership; writes require owner/admin/photographer; assigned users must be active members of the same studio |
| `/api/projects/[projectId]/schedule/[eventId]` | `PATCH`, `DELETE` | Active project-studio membership; write/delete roles checked; assigned users must be active same-studio members |

The gallery detail API route does **not** export `GET`; gallery metadata is returned by the gallery photos `GET` endpoint. Public `/api/public/shares/...` routes intentionally authorize by share token, expiry, password session, and share permissions rather than requiring a studio member.

## Phase 2 test fixtures and plan

Identifiers supplied in the master prompt:

- Varshith Photography: studio `188881aa-3cea-4caa-9695-8e27d625410e`.
- Knottheory Weddings: studio `0a1e38fe-f64b-49f8-9311-056285095263`.
- Varshith test gallery: `e99d8348-87c7-4be0-b167-744d94c34643`.
- The prompt reports active owner memberships and six ready photos in the Varshith gallery. These facts have not been independently verified against the live database.

Read-only checks to run as each real account:

1. Own-studio client and project list returns authorized data.
2. Other-studio client and project list is denied.
3. Other-studio gallery metadata and photo listing is denied or concealed.
4. Other-studio photo metadata and signed preview URL cannot be retrieved.
5. Direct storage reads of another studio's objects are denied.
6. Never exercise DELETE or other writes against real records. Use clearly disposable test records for role/write checks.

Exact browser checks when the two sessions are available:

1. Start the existing application against the intended Supabase project and open one profile signed in as Varshith Photography's owner and another signed in as Knottheory Weddings' owner.
2. In the Varshith profile, request `GET /api/clients?studioId=188881aa-3cea-4caa-9695-8e27d625410e` and `GET /api/projects?studioId=188881aa-3cea-4caa-9695-8e27d625410e`; both should return `200`.
3. In the Varshith profile, request the same endpoints with `studioId=0a1e38fe-f64b-49f8-9311-056285095263`; both should return `403`.
4. In the Varshith profile, request `GET /api/galleries/e99d8348-87c7-4be0-b167-744d94c34643/photos`; it should return `200`. Record one returned photo UUID locally without posting response bodies or signed URLs.
5. In the Knottheory profile, request `GET /api/clients?studioId=0a1e38fe-f64b-49f8-9311-056285095263` and `GET /api/projects?studioId=0a1e38fe-f64b-49f8-9311-056285095263`; both should return `200`.
6. In the Knottheory profile, request the same endpoints with the Varshith studio ID; both should return `403`.
7. In the Knottheory profile, request `GET /api/galleries/e99d8348-87c7-4be0-b167-744d94c34643/photos` and `GET /api/photos/<Varshith-photo-UUID>/signed-url`; each should return `404` (a `403` is also an acceptable denial if the handler is intentionally changed). A `200` or a signed URL is a failure. Do not print or share signed URLs.
8. Use the same user-scoped Supabase client and a disposable photo storage key to test preview/original object download from each account. Varshith should access its object; Knottheory should not. This requires a small local test harness or the existing app's authenticated client context; never use the service-role client for this check.
9. Do not run write/delete checks on real records. For role tests, use disposable records and a lower-privilege test member; owners alone cannot verify viewer/editor denial.

## Security and reliability findings to verify

1. **Tenant isolation still depends on external RLS/storage policy state for direct storage access.** The photo listing, signed-preview, and delete routes now perform explicit active studio membership checks based on the resource's `studio_id`; photo deletion also requires owner/admin. Direct bucket access remains subject to uninspected deployed storage policies. Code-level guards are present; live exploitability and deployed RLS/storage behavior remain unverified.
   - Files: `src/app/api/photos/[photoId]/route.ts`, `src/app/api/photos/[photoId]/signed-url/route.ts`, `src/app/api/galleries/[galleryId]/photos/route.ts`, `src/lib/supabase/storage.ts`.
   - Next step: inspect deployed RLS and storage policies read-only, then run reciprocal signed-in GET tests.
2. **Development upload page is hidden in production.** `src/app/dashboard/test-upload/page.tsx` embeds the test studio/gallery IDs and can submit a real upload. The upload API enforces authentication, active membership, and an owner/admin/photographer role. A production `GET /dashboard/test-upload` returned 404 after adding a production-only not-found layout; the route remains available in development.
3. **Large gallery responses are bounded but not paginated.** Gallery photo listing caps at 100 and signs preview and thumbnail URLs for each returned photo. More than 100 photos are not returned by this endpoint; signing work can scale to 200 URLs per request.
   - Files: `src/app/api/galleries/[galleryId]/photos/route.ts`, `src/app/api/public/shares/[token]/route.ts`.
4. **Photo deletion can leave orphaned storage objects.** The route deletes the database record before storage cleanup and returns `cleanupPending` if cleanup fails. Confirmed behavior; operational cleanup/retry is not established.
   - File: `src/app/api/photos/[photoId]/route.ts`.
5. **Upload format and size constraints are narrower than the product roadmap.** Current allowlist is JPEG/PNG/WebP and max input is 25 MB; the request parser now caps multipart bodies at the file limit plus 1 MiB even when `Content-Length` is absent. Sharp rejects malformed/unsupported content and caps pixel count. This is an implemented limitation, not an upload bypass finding.
   - File: `src/lib/supabase/storage.ts` and `src/app/api/photos/upload/route.ts`.
6. **Public share paths use the service-role client.** The helper is server-only; public routes hash tokens and check share status/expiry/permissions/password session in code. Database schema, token constraints, and rate-limit RPC behavior require external verification.
   - Files: `src/lib/supabase/admin.ts`, `src/app/api/public/shares/[token]/route.ts`, related public-share routes, and `src/lib/public-gallery/rate-limit.ts`.
7. **Lint is not clean.** Current full run reports 25 errors and 12 warnings, including React hook effect rules, unescaped JSX apostrophes, and unused values. Fix in scoped batches while preserving UI behavior.
8. **Application membership decisions now have a small unit-test seam.** `src/lib/auth/studio-membership.ts` validates exact user/studio IDs, active status, and role. Client/project collection access, upload, gallery-photo listing, signed preview, photo deletion, gallery detail, and gallery-client project history use the helper. Six built-in Node tests cover the helper and upload processing with a mocked membership query builder. They do not inspect deployed RLS or prove cross-studio isolation.

## External dependencies and blockers

- Supabase live database access is needed to inspect deployed RLS/storage policies. No database credentials or policy definitions are documented in this repository.
- Two real signed-in owner sessions and an accessible app/browser are needed for the reciprocal isolation tests. No app server was listening on ports 3000 or 3001 at the last check; the computer-use browser host was unavailable.
- Email, background jobs, payments, AI providers, monitoring, deployment, backups, and legal/privacy requirements need separate provider/project configuration and verification.

## Next actions, in sequence

1. Resume phase 2 when both authenticated studio sessions are available through a working browser host; record each HTTP outcome without printing private response bodies. If browser access remains unavailable, run the read-only DevTools checks from the handoff instructions.
2. Inspect live RLS and storage policies using read-only database access. Do not change policies without approval.
3. If tests or policy review confirms a vulnerability, report its impact and proposed fix, then implement an app-level fix where possible. Get approval before production policy changes.
4. Add route-level mock tests for denial responses and continue the live two-account tests when browser access is available; keep mocked tests separate from RLS verification.
5. Work through phases 4–18 in order, updating this tracker and validating each meaningful batch.

## Complete Security Verification — 2026-12-24

### Repository and live-access result

- Read-only repository searches for `supabase/**`, SQL files, migration files, `CREATE POLICY`, `ALTER TABLE ... ROW LEVEL SECURITY`, `storage.objects`, and policy definitions found **no checked-in schema, migrations, RLS policies, storage policies, or policy setup documentation**. The repository therefore cannot establish what is deployed.
- Browser automation reported that the browser access host is unavailable. No authenticated requests were sent to either studio, and no live cross-studio result is claimed.
- No service-role request was used for an authenticated isolation claim. The service-role client remains limited to explicitly authorized public-share server operations; those operations are not evidence of RLS enforcement.
- No production data was written or deleted, and no Supabase policy or storage setting was changed.

### Confirmed code-level access behavior

- Files updated in this pass: `src/components/clients/ClientsWorkspace.tsx`, `src/components/calendar/StudioCalendarWorkspace.tsx`, `src/app/dashboard/calendar/page.tsx`, `src/components/calendar/page.tsx`, `src/components/galleries/GalleryShareManager.tsx`, `src/app/dashboard/galleries/[galleryId]/page.tsx`, `src/components/galleries/GalleryPhotoGrid.tsx`, and `src/app/api/photos/[photoId]/signed-url/route.ts`. This tracker was also updated. Existing unrelated dirty/untracked files were left in place.
- Client and project collection routes require a signed-in user and an active membership matching the requested studio ID. A different studio ID returns `403` in the route code. Detail routes derive the resource's studio and apply membership checks.
- Gallery photo listing derives the studio from the gallery and checks active membership before selecting/signing preview and thumbnail objects. A missing or foreign gallery is concealed with `404`.
- The private signed-preview endpoint resolves the photo's studio, checks active membership, and returns `404` for a missing/foreign photo. It does not return a signed URL to a nonmember in the expected no-row/no-membership path.
- Original media is delivered by the public-share download endpoint through a server-only admin client after validating the share, password session, permissions, and that the photo belongs to that share. A valid download-enabled share intentionally grants bearer access; this route is not proof of private bucket RLS.
- Upload uses the signed-in server client and requires active owner/admin/photographer membership; generated storage keys begin with `<studioId>/<galleryId>/`. Uploads go to `photo-originals`, `photo-previews`, and `photo-thumbnails`. Deletion requires owner/admin in the API. Deployed bucket privacy and direct-object policies remain unknown.
- Expected unauthenticated responses are `401`; nonmember collection/share-manager requests are `403`; foreign/missing gallery/photo resource requests are `404`. Membership/database lookup failures are deliberately reported as `500` in some paths because they are operational errors. A real HTTP test must distinguish those infrastructure failures from an ordinary denied request; no live response status is verified yet.
- Signed preview and thumbnail URLs are short-lived bearer URLs (currently 60 seconds). Anyone who already possesses a still-valid URL can use it until expiry. The authorization boundary being tested is whether another studio's signed URL can be obtained and whether direct private storage access is denied; a previously issued URL cannot be bound to the original browser session.

### Role controls reviewed

| Feature | API permission | UI status after this review |
| --- | --- | --- |
| Client create/edit | Owner, admin, photographer | Controls now shown to those roles only; viewer/editor no longer see edit/create actions. |
| Client delete | Owner, admin | Existing UI/API gate matches. |
| Project create/edit/status | Owner, admin, photographer | Existing UI/API gate matches. |
| Project delete | Owner, admin | Existing UI/API gate matches. |
| Gallery create/edit | Owner, admin, photographer | Existing UI/API gate matches. |
| Gallery archive | Owner, admin | Existing UI/API gate matches. |
| Gallery share list/create | Owner, admin, photographer | Share panel now hidden for editor/viewer, matching API denial. |
| Gallery share revoke | Owner, admin | Revoke control now hidden for photographer; API remains owner/admin only. |
| Calendar event create/edit | Owner, admin, photographer | Add/edit controls now hidden for editor/viewer; handlers also guard the role. |
| Calendar event delete | Owner, admin | Delete control now hidden for photographer; handler also guards the role. |
| Photo upload/cover | Owner, admin, photographer | Existing UI/API gate matches. |
| Photo delete | Owner, admin | Existing UI/API gate matches. |
| Comment moderation | Owner, admin | Existing UI/API gate matches. |

This is a code/UI consistency review, not proof that database policies enforce the same roles. UI hiding is not an authorization boundary; server route checks remain authoritative.

### Read-only Supabase Dashboard checks still required

In the intended Supabase project's **SQL Editor**, run these SELECT-only queries. Do not use service-role behavior or a Dashboard query result as proof of a signed-in HTTP request. Save the returned policy names and expressions for review; redact no policy logic, but do not include tokens or secrets.

1. List every policy for the requested relations:

```sql
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and tablename in
  ('studios', 'studio_members', 'clients', 'projects', 'galleries', 'photos', 'gallery_shares'))
   or (schemaname = 'storage' and tablename = 'objects')
order by schemaname, tablename, policyname;
```

2. Confirm RLS is enabled on each existing target table:

```sql
select n.nspname as schema_name, c.relname as table_name,
       c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p')
  and ((n.nspname = 'public' and c.relname in
    ('studios', 'studio_members', 'clients', 'projects', 'galleries', 'photos', 'gallery_shares'))
    or (n.nspname = 'storage' and c.relname = 'objects'))
order by n.nspname, c.relname;
```

3. Confirm the three media buckets are private and exist:

```sql
select id, name, public
from storage.buckets
where id in ('photo-originals', 'photo-previews', 'photo-thumbnails')
order by id;
```

4. Find policy-referenced helper functions and inspect their definitions and `SECURITY DEFINER` flags:

```sql
with policy_text as (
  select coalesce(qual, '') || ' ' || coalesce(with_check, '') as expression
  from pg_policies
  where (schemaname = 'public' and tablename in
    ('studios', 'studio_members', 'clients', 'projects', 'galleries', 'photos', 'gallery_shares'))
     or (schemaname = 'storage' and tablename = 'objects')
)
select n.nspname as schema_name, p.proname,
       p.prosecdef as security_definer, pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'storage')
  and exists (select 1 from policy_text t where position(p.proname in t.expression) > 0)
order by n.nspname, p.proname;
```

Review that policies scope every private table row to the active `auth.uid()` membership for the row's studio (or its parent gallery), deny self-elevation of studio membership roles/status, and apply the intended write-role checks. For `storage.objects`, review each operation (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) and ensure object folder 1 is the studio UUID and the user's membership is active. Confirm no public bucket is used for original, preview, or thumbnail media. These checks are read-only; do not edit policies from this pass.

To identify one cross-studio object key for testing, a Dashboard SQL Editor SELECT may inspect only the three path columns (do not copy signed URLs or file contents):

```sql
select studio_id, gallery_id, storage_key, preview_key, thumbnail_key
from public.photos
where studio_id in
  ('188881aa-3cea-4caa-9695-8e27d625410e', '0a1e38fe-f64b-49f8-9311-056285095263')
  and processing_status = 'ready'
order by created_at desc
limit 1;
```

The Dashboard SQL Editor is privileged for fixture discovery. Its ability to read these rows does **not** test RLS. Test the returned object keys only with an authenticated, user-scoped Supabase client for each account; never use the service-role key. Use `.list('<otherStudioId>/', { limit: 1 })` and, if a key is returned, `.download(key)` against each of the three buckets. Both are reads. Record only allow/deny and HTTP/error status, not object names or bytes. A valid signed URL is a separate bearer-token path and should be allowed until its 60-second expiry.

### Non-destructive two-account HTTP procedure

Use two separate browser profiles signed in as real active owners of the two studios, on the intended app/Supabase project. Keep all requests GET-only. In each browser's DevTools Console, issue same-origin `fetch()` requests with `{ cache: 'no-store' }`; print only `response.status` and a short test label, never response bodies, cookies, access tokens, or signed URLs.

1. In the Varshith profile, request:
   - `GET /api/clients?studioId=188881aa-3cea-4caa-9695-8e27d625410e` → expect `200`.
   - `GET /api/projects?studioId=188881aa-3cea-4caa-9695-8e27d625410e` → expect `200`.
   - `GET /api/galleries?studioId=188881aa-3cea-4caa-9695-8e27d625410e` → expect `200`.
   - Request those three collection endpoints with Knottheory studio ID `0a1e38fe-f64b-49f8-9311-056285095263` → expect `403` for each.
2. In the Knottheory profile, perform the reciprocal requests: own clients/projects/galleries → `200`; the same three endpoints with Varshith studio ID → `403`.
3. Obtain one gallery ID and one ready photo ID from each studio's own authenticated gallery view. Varshith's previously supplied gallery fixture is `e99d8348-87c7-4be0-b167-744d94c34643`, but its current existence/status has not been checked. Keep photo IDs local.
4. In each profile, request the other studio's `GET /api/galleries/<otherGalleryId>/photos` and `GET /api/photos/<otherPhotoId>/signed-url` → expect `404` (a deliberate `403` denial is acceptable). `200`, a returned URL, or `500` for an ordinary nonmember denial is a failure. Also try the reciprocal Varshith gallery/photo from Knottheory and Knottheory gallery/photo from Varshith.
5. On each own gallery, confirm the authorized photo list and signed preview endpoint return `200`; do not copy or display any returned URL. Check a not-ready/unknown photo only if the own gallery already has one; do not create or change records.
6. With one other-studio `storage_key`, `preview_key`, and `thumbnail_key` identified by the read-only SQL above, perform user-scoped `.list()`/`.download()` checks as both accounts for all three private buckets. A foreign studio's direct storage list/read must be denied and must not return bytes. Never use an already-issued signed URL for this check, since the URL is intentionally a temporary bearer credential.
7. For original media via `/api/public/shares/<token>/photos/<photoId>/download`, test only a known nonexistent/revoked token (expect denial, normally `404`/`401`) or an existing share whose permissions explicitly deny downloads. Do not test with a valid download-enabled share and do not share any token. A valid, active download-enabled link is intentionally allowed by product behavior.
8. If any ordinary foreign-resource request returns `500`, preserve only the method, path template, status, and timestamp in the report. Do not log response bodies, query strings containing share tokens, request headers, or signed URLs.

Until these two real sessions and the deployed policy results are available, cross-studio isolation remains **pending**, not verified. The nine Node tests are mocked/local unit tests and do not exercise RLS, Storage HTTP policy enforcement, or real account sessions.

## Product Development Batch — Client archive and filtering

### Completed

- Added combined client search and archive-status filters (`All clients`, `Current`, `Archived`). The initial `All clients` view preserves the former directory behavior.
- Added status badges and reversible Archive/Restore actions. Archive changes `client_status` and does not delete the client or linked projects.
- Added server-side validation for `active` and `archived`; only active studio owners and admins may change this status. Existing client-field edits remain available to owner/admin/photographer roles.
- Reused the already-selected `clients.client_status` field. No migration or Supabase configuration change was made. The repository has no schema definition to establish the deployed column constraint, so confirm that the existing database accepts `active` and `archived` before using these actions against production. API update errors remain visible in the UI.
- Refactored the client list's initial fetch so ESLint passes without disabling a rule.

### Files changed

- `src/app/api/clients/[clientId]/route.ts`
- `src/components/clients/ClientsWorkspace.tsx`
- `src/lib/clients/status.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 9 tests total. The new status/filter tests are local helper tests, not Supabase route or RLS integration tests.
- ESLint on all four changed source/test files: passed.
- `git diff --check`: passed; existing LF/CRLF notices remain.
- `npm.cmd run build`: passed; Next.js 16.5.3 compiled and generated all 26 static pages successfully.

### Next implementation task

Completed in the following project schedule assignment batch below. The next priority is to inspect current membership and invitation structures and finish team administration using existing structures where available. Request approval before any schema or policy change.

## Product Development Batch — Project task assignment directory

### Completed

- Replaced the project task form's raw user UUID input with a select of active members in the current studio. It supports unassigned tasks, labels members by available profile name and role, and retains a safe fallback for existing assignments when member/profile data cannot be loaded.
- Added `GET /api/studios/[studioId]/members`. It uses the signed-in Supabase client, checks the requesting user's active membership, filters the roster to active memberships in the requested studio, and allows only owner/admin/photographer assignment roles. It returns user IDs, roles, and available full names; it does not return emails or use the service-role client.
- The existing task API still validates an assignee against an active membership in the task's studio before saving. No task schema, policy, or storage change was made.
- The roster query is session/RLS-backed. Since deployed RLS was not inspected, a restrictive `studio_members` or `profiles` SELECT policy could limit available names; the UI surfaces a member-directory error or uses a short ID fallback rather than fabricating a name.

### Files changed

- `src/app/api/studios/[studioId]/members/route.ts`
- `src/components/projects/ProjectTasksWorkspace.tsx`
- `src/lib/studios/members.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 11 tests total. Directory mapping and role tests are local/mocked unit tests, not live RLS tests.
- ESLint on all changed files in this batch: passed.
- `git diff --check`: passed; existing LF/CRLF notices remain.
- `npm.cmd run build`: passed; Next.js 16.5.3 compiled and generated all 26 static pages.

### Next implementation task

Inspect the existing `studio_members` fields, invitation routes, and dashboard components. Complete team management only with the existing schema and authenticated role checks; if invitation storage or policy changes are required, document the needed shape and ask before changing the database.

## Product Development Batch - Project schedule and studio calendar assignments

### Completed

- Added active studio member selectors to project schedule and studio calendar event forms. Assignment uses the existing `assigned_to` field and authenticated member-directory endpoint.
- Added readable member names and roles to schedule and calendar items, with a short ID fallback when a profile name or roster entry is unavailable. Roster failures are shown in the UI, and unchanged existing assignments are preserved when the roster cannot be loaded.
- Closed the project schedule assignment gap in both exposed route families (`/events` and `/schedule`). POST and PATCH now look up an active member scoped to the event's studio before accepting an assignee. A roster lookup error returns a server error; a missing, inactive, or foreign assignee is denied with 403.
- Refactored initial calendar and project schedule fetches to avoid calling state-setting loaders directly from effects. No database, RLS, storage, or notification behavior was changed.
- Added local unit cases for exact studio, user, and active assignee checks plus display-label fallbacks. These tests validate pure helper behavior, not the API routes or deployed Supabase policies.

### Files changed

- `src/app/api/projects/[projectId]/events/route.ts`
- `src/app/api/projects/[projectId]/events/[eventId]/route.ts`
- `src/app/api/projects/[projectId]/schedule/route.ts`
- `src/app/api/projects/[projectId]/schedule/[eventId]/route.ts`
- `src/components/calendar/StudioCalendarWorkspace.tsx`
- `src/components/projects/ProjectScheduleWorkspace.tsx`
- `src/components/studios/useStudioMemberDirectory.ts`
- `src/lib/studios/members.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 13 tests total. Assignment tests are local unit tests; no authenticated route or RLS integration test was performed.
- ESLint on all nine changed source and test files: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for five pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 compiled and generated all 26 static pages.

### Remaining work

- Verify current `studio_members` and invitation schema in read-only Supabase Dashboard access before implementing team invitations. No schema definition is present in this repository.
- Test team and assignment role gates with real authenticated accounts; mocked tests do not establish RLS or cross-studio isolation.
- Finish other Phase 1 lifecycle gaps after team structure review, including reminder delivery and activity-history completeness.

### Next implementation task

Completed below in the dashboard upcoming-schedule batch. Next, inspect current notification and reminder paths to determine whether event reminders can use existing persisted structures without a schema or background-service change.

## Product Development Batch - Read-only active studio team directory

### Completed

- Added `/dashboard/team` for active studio members with the existing assignment-directory role gate (owner, admin, photographer). The page authenticates and loads the current user's active studio membership server-side behind a Suspense boundary.
- Added a responsive read-only member roster showing available profile names and roles, with short ID fallback, loading, empty, and error states. The component fetches the existing `GET /api/studios/[studioId]/members` endpoint; no extra API or database object was created.
- Added a Team link to the dashboard navigation for the same roles. No invitation, role-change, removal, or other write controls are shown.
- Scoped cached client-side member-directory state to its studio ID so a roster from a previous studio is not rendered while a new studio's list is loading. Project detail workspaces are keyed by studio and project IDs to reset nested task/schedule state on navigation.
- Read-only repository search found no invitation routes/components and no migration/schema definitions. Current code selects `studio_id`, `user_id`, `role`, and `status` from `studio_members`; this does not establish the deployed schema or RLS policies.
- Next.js 16.5.3 documentation for `connection()`, pages, and authentication with Cache Components was reviewed before adding the page. Request-time session and membership reads run inside the page's Suspense child.

### Files changed

- `src/app/dashboard/team/page.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/dashboard/projects/[projectId]/page.tsx`
- `src/components/projects/ProjectTasksWorkspace.tsx`
- `src/components/studios/StudioTeamDirectory.tsx`
- `src/components/studios/useStudioMemberDirectory.ts`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 13 tests total; no new live Supabase or route integration test was added.
- ESLint on the team page, dashboard page, project page, task workspace, shared member hook, and directory component: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for five pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Invitations and role changes require a read-only check of the deployed invitation/membership schema and RLS. Do not infer that structure from current select statements.
- Real account tests for cross-studio roster access and profile visibility remain pending. Unit tests are mocked/pure-helper tests and do not validate deployed policies.
- Continue Phase 1 project/calendar workflow improvements with existing authorized data while invitation schema checks remain pending.

### Next implementation task

Completed below in the dashboard upcoming-schedule batch. Next, inspect current notification and reminder paths to determine whether event reminders can use existing persisted structures without a schema or background-service change.

## Product Development Batch - Dashboard upcoming schedule

### Completed

- Added a 30-day upcoming schedule section to the studio dashboard using the existing authenticated `/api/calendar` GET endpoint for events and task deadlines.
- Shows the next five upcoming items with type/status, date/time, and a link to the related project or full calendar. Completed and cancelled tasks are omitted from this preview.
- Added loading, empty, error, and working retry states. No new API, table, background process, or Supabase setting was added.
- Added a pure-helper unit test for excluding completed and cancelled tasks from the preview.

### Files changed

- `src/app/dashboard/page.tsx`
- `src/components/studios/UpcomingStudioSchedule.tsx`
- `src/lib/calendar/upcoming-schedule.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 14 tests total. The new preview test is local unit coverage, not an authenticated API or RLS test.
- ESLint on the changed dashboard, component, helper, and test files: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for five pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Real authenticated account and RLS verification remains pending; this dashboard summary uses the existing session-backed calendar API.
- Event reminders still have no verified background delivery path. Inspect existing notification and persisted reminder structures before adding automation; do not infer a cron/job service or add schema.
- Team invitations and role changes remain pending deployed schema and RLS checks.

### Next implementation task

Reminder inspection found `reminder_minutes` is stored on calendar events and notifications can be inserted for assignment changes, but there is no scheduled worker/cron configuration in the repository to deliver event reminders. Do not emulate background delivery from a page request because it would be unreliable and could create duplicate notifications. Gallery upload progress, photo ordering, and safer share management are implemented below.

## Product Development Batch - Gallery bulk upload progress

### Completed

- Added per-file byte progress to the existing sequential gallery upload flow with an accessible progress bar and percentage label. When bytes finish transferring but server-side image processing is still underway, the item shows `Processing...` until the API responds.
- Preserved per-file success and failure messages, the existing 25 MB and MIME checks, server API, and current upload sequence.
- Added unique result keys so two selected files with the same filename do not update each other's progress or status.
- Added unit coverage for progress clamping and distinct same-name upload result keys.

### Files changed

- `src/components/galleries/GalleryPhotoGrid.tsx`
- `src/lib/galleries/upload-progress.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 15 tests total. Progress/helper tests are local unit tests; they do not exercise an actual browser upload or Supabase Storage.
- ESLint on the changed photo grid, helper, and test file: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for five pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Upload percentage reports browser-to-API byte transfer. The existing API does not return server-side Sharp processing progress, so the UI reports `Processing...` after transfer until a final response.
- Cross-studio storage/RLS verification remains pending; this UI continues to call the existing session-authenticated upload API.
- Persistent sorting is implemented below using the existing `sort_order` field and a same-route PATCH method.

### Next implementation task

Completed below in the photo-ordering and gallery-sharing batches. Next, inspect the existing public gallery comments and favorites experience against its current APIs, then complete a confirmed client feedback gap without adding overlapping routes or schema.

## Product Development Batch - Persistent gallery photo ordering

### Completed

- Added `PATCH /api/galleries/[galleryId]/photos` on the existing route. It derives the studio from the gallery, requires an authenticated active member with owner/admin/photographer role, and validates that submitted ordered IDs are the complete, unique ready-photo set for that gallery.
- Added Move up/Move down controls to the gallery photo grid. The order is persisted through the route and reloaded after a partial failure.
- Reuses the existing `photos.sort_order` field already selected by the GET route and set during upload. No schema or policy change was made.
- Updated the gallery grid to accept the current photos API's camelCase name/media fields as well as snake_case upload responses.
- Reordering is capped at 100 ready photos, matching the existing gallery list cap. The route updates rows sequentially rather than transactionally; a database error can leave some sort positions updated, and the UI reports the error and reloads the current order.
- Added local unit coverage for complete, unique order validation. It does not exercise API authentication/role checks or deployed RLS.

### Files changed

- `src/app/api/galleries/[galleryId]/photos/route.ts`
- `src/components/galleries/GalleryPhotoGrid.tsx`
- `src/lib/galleries/upload-progress.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 16 tests total. Photo-order validation is a local helper test, not a route/RLS integration test.
- ESLint on the photo route, gallery photo grid, helper, and test file: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for five pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Confirm the deployed `photos.sort_order` column and update RLS allow the authenticated writer path. Repository code uses the field, but deployed schema/policies were not inspected.
- Galleries with more than 100 ready photos cannot be reordered through the current capped list.
- Real authenticated cross-studio photo and storage tests remain pending.

### Next implementation task

Inspect the existing public gallery comments and favorites experience against its current APIs, then complete a confirmed client feedback gap without adding overlapping routes or schema.

## Product Development Batch - Client and project list pagination

### Completed

- `GET /api/clients` now accepts an optional validated `page` query parameter. It keeps the existing default response page, returns at most 500 rows plus a lookahead row, and includes an exact total count and `hasMore` metadata. Existing active studio membership checks and client studio filtering remain in place.
- `GET /api/projects` now accepts the same bounded page parameter, returns at most 100 rows plus a lookahead row, and includes count/page/`hasMore` metadata. Existing authentication, active membership, status validation, and studio filtering remain in place.
- The client directory and project workspace append further pages on demand. They show exact total counts and explain that their search and local status counts cover loaded rows. Existing create/edit/archive/status/delete flows remain intact.
- Added unit coverage for invalid page values and range calculation. These are helper tests; they do not make Supabase requests or verify database RLS.
- No Supabase schema, RLS policy, storage setting, or production record was changed.

### Files changed

- `src/app/api/clients/route.ts`
- `src/app/api/projects/route.ts`
- `src/components/clients/ClientsWorkspace.tsx`
- `src/components/projects/ProjectsWorkspace.tsx`
- `src/lib/pagination.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 22 built-in Node tests. Node printed its existing `MODULE_TYPELESS_PACKAGE_JSON` performance warning; no test failed. The pagination checks are unit tests, not route integration, Supabase, or RLS tests.
- ESLint on both API routes, both changed workspaces, the pagination helper, and the test file: passed without lint errors or warnings.
- `git diff --check`: passed. Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed on Next.js 16.5.3; all 27 static pages generated. Build output identified `.env.local` by filename only and printed no secret values.

### Remaining work and risks

- Search and status filtering in the client and project workspaces is local to loaded pages. Users may need to load more pages before a match appears. Project status summary counts also reflect loaded project rows; the all-project count is exact.
- The project create/edit client selector still consumes the first 500 clients. Client project history and other client/project lookup surfaces that call these endpoints without a page parameter still consume the first page. Their behavior is backward-compatible, but large studios can see incomplete lookup/history results.
- Exact total counts may add query cost for very large studios; production query performance has not been measured.
- Live RLS, Storage, signed media access, and cross-studio isolation remain unverified with two genuinely authenticated studio accounts. Unit tests do not establish those properties.

### Next implementation task

Review client project history and the project/client lookup surfaces that still consume only the first page. Add bounded, usable continuation or targeted filtering where the current UI can otherwise omit valid records, preserving existing authorization and avoiding schema changes.

## Product Development Batch - Paginated client history and studio selectors (2026-12-25)

### Completed

- Added an optional `clientId` filter to `GET /api/projects`. The filter is validated as a UUID and is applied alongside the existing studio filter, active membership check, status filter, and bounded page range. Existing `GET` callers that omit it keep their prior behavior.
- Client profile history and the client list's project history now request only projects linked to the selected client and offer bounded continuation. Their totals come from the filtered API count.
- The project form's registered-client selector and gallery project selector can load additional bounded pages. The gallery workspace also exposes project continuation outside its modal so loaded projects can resolve more gallery-to-project labels.
- Reworked client detail and gallery initial fetches so state updates happen from asynchronous request completion in the effect. Gallery cover images now use `next/image` with `unoptimized` to preserve direct signed URL loading without relying on the remote image optimizer.
- Added a unit test for valid and invalid project-history client IDs. No schema, RLS, Storage setting, or production record was changed.

### Files changed

- `src/app/api/projects/route.ts`
- `src/components/clients/ClientDetailWorkspace.tsx`
- `src/components/clients/ClientsWorkspace.tsx`
- `src/components/galleries/GalleriesWorkspace.tsx`
- `src/components/projects/ProjectsWorkspace.tsx`
- `src/lib/projects/query-validation.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 23 built-in Node tests. Node continued to print the existing `MODULE_TYPELESS_PACKAGE_JSON` performance warning. The client filter and pagination checks are unit tests; no live Supabase or route integration test was performed.
- ESLint on all changed application and test files: passed without errors or warnings.
- `git diff --check`: passed. Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed on Next.js 16.5.3; all 27 static pages generated. Build output identified `.env.local` only by filename and printed no secret values.

### Remaining work and risks

- These screens load further pages only when requested. Search and status counts in client/project workspaces still reflect loaded rows, while exact overall totals are shown separately.
- Gallery cards can still show “Project unavailable” until the project associated with that gallery has been loaded from a later project page. The gallery workspace now provides a visible continuation control to load those pages.
- Exact counts and large page offsets have not been performance-tested against production data.
- Tests exercise pure pagination and validation helpers; they do not test route authorization, Supabase behavior, RLS, Storage, or cross-studio isolation. Those remain pending with two genuinely authenticated studio accounts.

### Next implementation task

Continue Phase 1 by reviewing the dashboard and project lifecycle for the next confirmed core workflow gap, then implement one bounded feature batch with authorization-preserving tests and update this record.

## Product Development Batch - Project task deadline visibility (2026-12-25)

### Completed

- Project tasks now show an overdue count and an `OVERDUE` marker for tasks whose due time has passed while the task is still open.
- Added task deadline filters for overdue, due in the next seven days, and no due date. Existing status and priority filters continue to combine with the deadline filter.
- Extracted deadline matching into a pure helper and added coverage for overdue, completed/cancelled, invalid, no-date, within-window, and outside-window cases.
- No task API behavior, role check, schema, RLS policy, or production record was changed.

### Files changed

- `src/components/projects/ProjectTasksWorkspace.tsx`
- `src/lib/projects/task-deadlines.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 24 built-in Node tests. The new deadline checks are pure helper tests, not API or live database tests. Node continued to print the existing non-failing module-type warning.
- ESLint on all changed application, helper, and test files: passed without errors or warnings.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed on Next.js 16.5.3; all 27 static pages generated. No secret values were printed.

### Remaining work and risks

- Deadline status is computed in the browser from the local clock and refreshes when the component renders; no background reminder delivery was added.
- Project task GET still has no explicit pagination. Its deployed response cap and behavior with unusually large task lists have not been verified.
- Team invitations/role changes, reminder delivery, live RLS, and cross-studio isolation remain pending.

### Next implementation task

Inspect the existing team directory, membership APIs, and repository schema artifacts to determine whether a safe invitation workflow can use the current schema. If that requires schema or policy changes, document the exact requirement and wait for approval before implementing it.

## Product Development Batch - Paginated project task list (2026-12-25)

### Completed

- The existing authenticated project task `GET` now accepts a bounded page parameter and returns up to 100 tasks with exact total count, page, and lookahead `hasMore` metadata. Stable due date, creation time, and ID ordering preserves repeatable pages for unchanged data.
- The existing task workspace loads additional pages on demand and displays exact total count separately from filters that apply to loaded task rows.
- Task deletion reloads the first page so deleting from an offset-paginated list cannot leave a gap before the next page.
- Existing authentication, active studio membership, project/studio binding, role checks for mutations, and task notification behavior remain unchanged. No schema, RLS, Storage setting, or production record was changed.

### Files changed

- `src/app/api/projects/[projectId]/tasks/route.ts`
- `src/components/projects/ProjectTasksWorkspace.tsx`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 24 built-in Node tests. Pagination helper coverage is unit-level and does not invoke this route or verify Supabase/RLS. Node printed its existing non-failing module-type warning.
- ESLint on the task route, task workspace, related changed routes/components/helpers, and test file: passed without errors or warnings.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed on Next.js 16.5.3; all 27 static pages generated. No secret values were printed.

### Remaining work and risks

- Task status and priority summary counts cover loaded task rows; filters also apply only to rows already loaded.
- Task pagination uses offset ranges, so concurrent task insertions or due-date changes while paging can shift later rows. Deleting through this UI reloads page one to avoid a stale offset gap.
- The team page and `/api/studios/[studioId]/members` are read-only. The repository has no migration/schema/policy artifacts describing invitation states, role update policy, or pending membership columns. A secure invitation/role workflow needs those deployed definitions inspected before code can be completed.
- Live RLS and cross-studio behavior remain unverified.

### Next implementation task

Continue the team-management review by confirming the deployed `studio_members` invitation fields and RLS rules through read-only Dashboard inspection or user-provided schema/policy definitions. Do not add invitation writes or use service-role access to bypass unverified policies.

## Product Development Batch - Paginated notification history (2026-12-25)

### Completed

- The existing authenticated `/api/notifications` GET now accepts a bounded page parameter and returns at most 50 recipient-specific notifications with exact total, page, and `hasMore` metadata. The active studio membership and `recipient_id` checks remain in place.
- The notification dropdown offers “Load older notifications,” shows the loaded and total count, and preserves older loaded rows when the 30-second first-page refresh updates recent notifications and the unread badge.
- Added a `key` by studio ID at the existing dashboard call site so notification rows are reset when the active studio changes.
- Existing mark-one-read and mark-all-read behavior remains unchanged. No schema, RLS, Storage setting, or production record was changed.

### Files changed

- `src/app/api/notifications/route.ts`
- `src/app/dashboard/page.tsx`
- `src/components/notifications/NotificationCenter.tsx`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 24 built-in Node tests. Existing pagination helper tests do not invoke notification route handlers or Supabase. Node printed the existing non-failing module-type warning.
- ESLint on the notification route, dashboard page, and notification component: passed without errors or warnings.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed on Next.js 16.5.3; all 27 static pages generated. No secret values were printed.

### Remaining work and risks

- Notification pagination uses offset ranges. Notifications arriving while someone is paging older history can shift offsets; the UI deduplicates repeated IDs but this behavior has not been browser-tested.
- No background task/event reminder delivery was added. Team invitation and role-change workflows still need deployed schema and RLS inspection.
- Live RLS, Storage, and cross-studio verification remain pending.

### Next implementation task

Confirm the deployed `studio_members` invitation fields and RLS rules through read-only Dashboard inspection or user-provided definitions. Keep the team screen read-only until the existing schema and policies are known; do not use service-role access to bypass them.

## Product Development Batch - Public gallery comment pagination and payload validation

### Completed

- Public comment and favorite POST/DELETE handlers now reject valid JSON values that are not objects (including `null`, arrays, strings, and numbers) with HTTP 400 before reading fields. Existing token, expiry, password-session, permission, visitor ownership, and rate-limit checks are preserved.
- Public photo comments now support bounded page requests ordered by creation time and ID. The API probes one extra row to return `hasMore` and a `nextPage` value without returning more than 100 comments per response.
- The client gallery now offers a `Load older comments` control, displays a `+` count while more comments remain, and ignores stale comment responses after a viewer switches photos. Deleting a comment reloads the current photo's first page so offset pagination does not skip a row after deletion.
- Refactored existing gallery/favorite/comment effect requests so their state updates happen after the network response. Changed-file ESLint now has no errors; the two existing `<img>` optimization warnings remain.
- Added local unit coverage for malformed JSON shape checks and bounded comment page parsing. These tests do not invoke the route handlers or Supabase.

### Files changed

- `src/app/api/public/shares/[token]/comments/route.ts`
- `src/app/api/public/shares/[token]/favorites/route.ts`
- `src/components/public/PublicGallery.tsx`
- `src/lib/public-gallery/request-validation.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 20 built-in Node tests. Payload and pagination checks are pure helper tests, not API integration or live Supabase tests.
- ESLint on all five changed TypeScript/test files: passed with two existing `<img>` optimization warnings in `PublicGallery.tsx`.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Comment/favorite route behavior, rate limits, and deployed table fields have not been exercised against live Supabase.
- Cross-studio authorization, RLS, and Storage isolation remain unverified against two genuinely authenticated studio accounts.
- Public preview and thumbnail URLs are signed for 60 seconds. Longer viewing sessions may need an authorized refresh path, especially for images that have not loaded yet.

### Next implementation task

Inspect the public gallery signed-preview URL lifecycle and add a token-authorized refresh path if the current client can outlive the 60-second URL expiry. Preserve share status, expiry, password, studio, gallery, and photo checks.

## Product Development Batch - Public preview URL refresh on failure

### Completed

- Reused the existing public share GET endpoint to refresh preview and thumbnail signed URLs after an image load failure. The endpoint rechecks share status, expiry, password session, gallery/studio binding, and ready photo membership before signing URLs.
- Coalesced simultaneous image failures into one refresh request and limited automatic retries to one per 10 seconds. A retry action appears if refresh fails or a photo still cannot load.
- Updated both gallery thumbnails and the open-photo preview after successful refresh. A revoked or expired link returns the client to an unavailable state; an expired password session returns it to the password prompt.
- No new route, database field, bucket, or storage setting was added.

### Files changed

- `src/components/public/PublicGallery.tsx`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 20 built-in Node tests. No live Supabase or browser test was added for signed URL refresh behavior.
- ESLint on the public share route, comments/favorites routes, public gallery component, validation helper, and test file: passed with two `<img>` optimization warnings.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Verify preview recovery against a real share in a browser after its signed URLs expire. This batch's validation is local code/type/build only.
- Cross-studio authorization, RLS, storage access, and share behavior remain unverified against live authenticated studio accounts and deployed Supabase policies.

### Next implementation task

Continue Phase 2 gallery workflows by reviewing photo selection, cover selection, and deletion behavior against existing gallery APIs, then implement a confirmed gap using current storage and authorization paths.

## Product Development Batch - Studio gallery photo pagination

### Completed

- The authenticated gallery photo GET route now accepts bounded `page` values, queries 100 photos at a time plus one look-ahead row, and returns the exact matching photo count and `hasMore` status.
- The studio photo grid now provides previous/next controls and current-page selection. Selected IDs remain selected across pages, so owners/admins can bulk-delete selections from multiple loaded pages.
- Single and bulk deletion refresh the current page and move to the previous page when deletion removes the final page. Changing gallery IDs remounts the grid so stale photo selections do not carry into another gallery.
- Reordering remains available for up to 100 photos, where the existing route validates a complete photo ID ordering. Galleries over 100 show the page range and an explanation that reordering is disabled instead of sending a request that the API would reject.
- Added helper tests for bounded page parsing, page ranges, and last-page adjustment after deletion. No database changes were made.

### Files changed

- `src/app/api/galleries/[galleryId]/photos/route.ts`
- `src/app/dashboard/galleries/[galleryId]/page.tsx`
- `src/components/galleries/GalleryPhotoGrid.tsx`
- `src/lib/galleries/photo-pagination.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 21 built-in Node tests. Photo pagination checks are helper tests; no authenticated route or deployed Supabase test was added.
- ESLint on the gallery photo route/page/grid, pagination helper, and test file: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Deployed RLS and storage access are still unverified. Page listing and sort writes use the authenticated Supabase client and existing membership checks.
- Exact photo counts require an exact-count query on the filtered gallery photos. Observe query cost on galleries with very large photo counts.
- Photo ordering for galleries over 100 remains unsupported by the existing complete-order API contract.
- Cross-studio authorization, RLS, and Storage isolation remain unverified against two genuinely authenticated studio accounts.

### Next implementation task

Review gallery cover, selection, and deletion workflows end to end, including loading states and authorization failure handling, then fix the next confirmed gap without changing schema or storage settings.

## Product Development Batch - Gallery deletion state and signed image handling

### Completed

- Single-photo deletion now has an in-flight state. Repeated DELETE requests and competing upload, reorder, cover, selection, or pagination actions are disabled until it finishes.
- Public gallery `<img>` elements now use Next.js `<Image unoptimized>` with known dimensions or `fill`, preserving direct delivery of the signed URLs. This avoids the Next image optimizer, which does not forward authentication headers, and removed the two image lint warnings.
- Public gallery preview recovery continues to coalesce image failures and request replacement signed URLs from the share-authorized GET route.

### Files changed

- `src/components/galleries/GalleryPhotoGrid.tsx`
- `src/components/public/PublicGallery.tsx`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 21 built-in Node tests.
- ESLint on the gallery photo route/page/grid, photo pagination helper, public gallery and share routes, public-gallery helper, and test file: passed with no warnings.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Studio gallery preview and thumbnail URL refresh was added in the following batch; browser verification remains pending.
- Browser verification of comment pagination, large-gallery selection/deletion, and signed preview refresh remains pending.
- RLS, Storage, and cross-studio isolation remain unverified against real authenticated accounts and deployed Supabase policies.

### Next implementation task

Add a coalesced refresh-on-error path for studio gallery preview URLs using the existing authenticated photo listing API. Preserve the active membership, gallery binding, and ready-photo checks.

## Product Development Batch - Studio gallery signed preview refresh

### Completed

- Studio gallery thumbnails and lightbox previews now refresh their signed URLs through the existing authenticated `/api/galleries/[galleryId]/photos` route when an image fails to load.
- Simultaneous image failures share one request, and automatic refresh attempts are throttled to one per 10 seconds. A retry control appears when refresh fails or an image remains unavailable.
- The existing authenticated photo route continues to enforce active membership, gallery/studio binding, and ready-photo filters before issuing replacement URLs.
- No new API route, schema, RLS policy, or storage setting was added.

### Files changed

- `src/components/galleries/GalleryPhotoGrid.tsx`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 21 built-in Node tests. No browser or live Supabase test was added for signed URL refresh behavior.
- ESLint on gallery photo route/page/grid, photo pagination helper, public gallery and share routes, public-gallery helper, and test file: passed without errors or warnings.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Browser verification of studio and public image refresh after signed URL expiry remains pending.
- Exact-count performance and reorder limit for very large galleries remain as documented above.
- Live RLS, Storage, and cross-studio isolation remain unverified against the two authenticated studios.

### Next implementation task

Review the project and client workspaces for lifecycle gaps in status changes, assignments, deadlines, and archive actions, then complete a confirmed core-management gap without database changes.

## Product Development Batch - Client and project lifecycle request guards

### Completed

- Client deletion now has an in-flight state, displays `Deleting...`, and prevents duplicate deletion requests. Archive/restore actions are disabled while a client deletion or archive update is pending.
- Project status changes and project deletion now serialize in-flight requests. Status controls and delete controls remain disabled until the request finishes, preventing rapid conflicting updates.
- The project workspace's initial data load now updates state from asynchronous request completion rather than calling its state-updating reload callback directly from an effect. Existing project/client data handling and role checks are preserved.
- Reviewed client archive/restore and project status/delete API checks. They derive the authenticated user's active studio membership and enforce owner/admin/photographer or owner/admin roles as appropriate. No API authorization change or database modification was needed.

### Files changed

- `src/components/clients/ClientsWorkspace.tsx`
- `src/components/projects/ProjectsWorkspace.tsx`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 21 built-in Node tests.
- ESLint on both changed workspaces: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- The client/project list APIs and large list performance have not been checked for bounded pagination in this batch.
- Real session authorization, RLS, and cross-studio isolation remain unverified.

### Next implementation task

Inspect client and project list API limits and UI behavior. Add bounded pagination only where large result sets are currently truncated or returned without a safe limit, preserving current filters and role checks.

## Product Development Batch - Gallery share protection visibility and request validation

### Completed

- Gallery share management now labels existing links that have password protection enabled. The API returns only a boolean derived from the stored hash; it does not return or log the password hash.
- Share creation now rejects JSON values with an invalid shape or field types with HTTP 400 instead of allowing malformed values such as `null` or numeric passwords to fall through to a server error.
- Extracted share request normalization and safe summary mapping into a small helper and added unit coverage for malformed requests, past expiry, permission defaults, expired status, and ensuring hash data is absent from the response summary.
- Removed render-time clock reads from the share manager. API status already marks expired links, while server validation remains authoritative for expiration dates.
- Existing authenticated membership/role authorization, create/revoke behavior, password hash storage, and public download permission checks remain in place. No Supabase settings or schema were changed.

### Files changed

- `src/app/api/galleries/[galleryId]/shares/route.ts`
- `src/components/galleries/GalleryShareManager.tsx`
- `src/lib/galleries/shares.ts`
- `tests/studio-membership.test.mjs`
- `PROJECT_PROGRESS.md`

### Validation for this batch

- `npx.cmd tsc --noEmit`: passed.
- `npm.cmd test`: passed, 18 built-in Node tests. Share checks are unit tests for pure helpers, not route integration tests or live Supabase tests.
- ESLint on all four changed TypeScript/test files: passed.
- `git diff --check`: passed; Git printed existing LF/CRLF notices for pre-existing modified files.
- `npm.cmd run build`: passed; Next.js 16.5.3 generated all 27 static pages.

### Remaining work

- Cross-studio authorization, RLS, and Storage isolation remain unverified against two genuinely authenticated studio accounts.
- Share create/list/revoke and public password/download behavior have not been exercised against the deployed Supabase schema or policies in this batch.
- The manager supports creating and revoking links, but does not edit an existing link's expiry or permissions; no edit route was added because that workflow was absent from the existing API.

### Next implementation task

Inspect the existing public gallery comments and favorites experience against its current APIs, then complete a confirmed client feedback gap without adding overlapping routes or schema.
