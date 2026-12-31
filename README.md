<div align="center">

![PHOTOTHEORY animated studio workflow](./assets/phototheory-workflow.svg)

# PHOTOTHEORY

### Your photography workspace.

**Photography, intelligently connected.**

A studio workspace for managing clients, projects, galleries, photo delivery, client proofing, and day-to-day operations without losing sight of the details.

<p>
  <a href="https://www.phototheory.in/"><strong>Website</strong></a> ·
  <a href="https://www.instagram.com/photo.theoryy/"><strong>Instagram</strong></a> ·
  <a href="mailto:photo.theoryy@gmail.com"><strong>Contact</strong></a>
</p>

![Next.js](https://img.shields.io/badge/Next.js-16.5.3-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Backend-3FCF8E?logo=supabase&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Provider-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-336791?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Containerized-2496ED?logo=docker&logoColor=white)
![Status](https://img.shields.io/badge/Status-Active_development-B9A486)

</div>

---

## The idea

Photography businesses run on more than photographs. Every booking brings conversations, people, schedules, tasks, image selections, revisions, approvals, and delivery.

PHOTOTHEORY is being built to bring those connected activities into one considered workspace. It is designed for independent photographers and photography studios that want a clearer way to manage the work around every shoot.

**The goal:** spend less time switching between disconnected tools and more time doing the creative work.

## Explore the workflow

The product follows the natural flow of a photography assignment:

1. **Organise clients** and keep their details accessible.
2. **Plan projects** with schedules, tasks, and responsibilities.
3. **Manage galleries** and upload, organise, and prepare photographs.
4. **Share work privately** with clients through controlled gallery links.
5. **Collect selections and feedback** with favorites, comments, and proofing.
6. **Understand engagement** through gallery activity and client interaction.

The animated workflow above is a product overview, not a live application preview.

## Product capabilities

### Studio workspace

- A central dashboard for studio work.
- Studio membership and role-aware access.
- Team directory for active studio members.
- Roles include owner, admin, photographer, editor, and viewer, with permissions enforced by the application and database policies.

### Clients and projects

- Client records and client detail views.
- Projects associated with studio work and clients.
- Project tasks and assignee selection.
- Calendar events for shoots, weddings, meetings, editing deadlines, album delivery, client follow-ups, payment reminders, and personal scheduling.
- Notifications for supported studio workflows.

### Photo galleries

- Gallery creation and management.
- Photo uploads for JPEG, PNG, and WebP files.
- Application upload limit: 25 MB per image.
- Private photo storage with generated previews and thumbnails.
- Gallery cover selection.
- Gallery states for draft, published, and archived workflows.
- Gallery access modes including private, link-based, and password-protected sharing.

### Client sharing and proofing

- Share links that can be revoked.
- Password-protected gallery access.
- Download, favorite, and comment permissions.
- Client favorites and comments.
- Photo proofing workflows, revision notes, and selection review.
- Gallery activity and engagement reporting.
- Activity filters and CSV export in supported views.

### Studio operations

- Calendar and project scheduling.
- Task assignment.
- Notifications.
- Gallery comment moderation.
- Gallery activity dashboards.
- Client engagement reporting.
- Team directory and membership-aware assignment options.

### Privacy-first AI face search (in development)

PHOTOTHEORY is developing a photographer-led, consent-gated face workflow.

The current implementation direction is deliberately conservative:

- A photographer records documented permission for an individual subject.
- The photographer explicitly selects that subject and marks a face region in a photo.
- Only the selected crop is sent to the configured embedding provider.
- Processing jobs are tied to the relevant consent record.
- Consent is checked before processing and again before embeddings are saved.
- Withdrawal cancels queued and processing jobs and removes embeddings associated with that consent.
- Face grouping is isolated by consent record and model version.

**Important:** The application-side face-processing workflow, database migrations, worker, and self-hosted Python embedding provider are implemented in this development branch. The provider has not yet been deployed or connected to a live application environment. Production use still requires provider hosting, secrets and scheduler configuration, commercial and biometric privacy review, representative accuracy evaluation, and end-to-end operational testing. The first implementation does not perform automatic gallery-wide face detection and does not include client selfie search.

## Product principles

| Principle | What it means |
| --- | --- |
| Photographer-first | The workflow should support the way studios actually organise shoots and deliver photographs. |
| Client clarity | Sharing, selections, feedback, and delivery should be straightforward for clients. |
| Privacy by design | Private storage, access checks, controlled sharing, and explicit consent for biometric processing. |
| Connected workflow | Client, project, gallery, and proofing work should relate to one another. |
| Thoughtful design | A calm, editorial workspace that keeps the focus on the photography. |

## How the application is built

PHOTOTHEORY is built as a TypeScript web application with a separate Python service for consent-gated face processing.

### Core web application

| Layer | Technology currently used |
| --- | --- |
| Runtime and package management | Node.js, npm |
| Web framework and routing | Next.js 16.5.3 App Router |
| UI library | React 19.3.1, React DOM |
| Application language | TypeScript 5 |
| Styling and build integration | Tailwind CSS 4, Turbopack |
| Authentication and database client | Supabase Auth, Supabase JavaScript client |
| Server-side session integration | @supabase/ssr |
| Database | Supabase PostgreSQL |
| Vector extension | pgvector, with 512-dimensional face embeddings |
| Image processing | Sharp |
| PDF generation | jsPDF, jsPDF-AutoTable |
| Code quality and tests | ESLint 10, Node.js test runner |

### AI face-processing service

| Layer | Technology currently used |
| --- | --- |
| Language and runtime | Python 3.11 |
| HTTP API | FastAPI, Uvicorn |
| Face detection and landmarks | OpenCV Zoo YuNet |
| Face recognition and embeddings | AuraFace-v1 glintr100 ONNX model |
| Model inference | ONNX Runtime |
| Numerical processing | NumPy |
| Image alignment | OpenCV affine alignment to an ArcFace-compatible template |
| Packaging | Docker, Docker Compose |
| HTTPS reverse proxy | Caddy |
| Model artifacts | Downloaded separately with SHA-256 verification; model weights are not committed to Git |

The Python provider is implemented but not yet deployed. Its model files must be downloaded and mounted in the hosting environment before the service can become healthy.

### CI and delivery

| Area | Technology currently used |
| --- | --- |
| Source control | Git and GitHub |
| Continuous integration | GitHub Actions |
| Container image build and publishing workflow | Docker and GitHub Container Registry (GHCR) |
| Application and provider checks | TypeScript, Node.js tests, Next.js production build, Python unit tests, Docker image build |
| Face-processing worker scheduling | GitHub Actions workflow, subject to deployment and secret configuration |

### Architecture at a glance

~~~mermaid
flowchart TD
    A[Studio team] --> B[PHOTOTHEORY web app]
    C[Clients] --> D[Private gallery share]
    B --> E[Next.js server routes]
    D --> E
    E --> F[Supabase Auth and Postgres]
    E --> G[Private Supabase Storage]
    E --> H[Gallery activity and proofing]
    E --> I[Consent-gated face jobs]
    I --> J[Protected processing worker]
    J --> K[Configured embedding provider]
    J --> F
~~~

The Python provider and worker code are present in this development branch. Operational face processing remains unavailable until the provider is deployed, the application and scheduler secrets are configured, and live end-to-end checks pass.

## Security and privacy

Photography galleries can contain personal and private material. The application is being developed with access control as a core requirement.

Current implementation includes:

- Supabase authentication and server-side session handling.
- Studio membership checks for protected studio operations.
- Role-aware write and delete permissions in supported workflows.
- Private storage buckets for original photos, previews, thumbnails, and other studio assets.
- Controlled public gallery sharing with revocation and optional password protection.
- Server-generated signed URLs for private media access.
- Request validation and upload size/type checks.
- Consent-linked face-processing jobs and database-side consent rechecks.

Security work is ongoing. Before production use, the complete deployment must be tested for cross-studio access, storage policy enforcement, signed URL expiry, authentication edge cases, and consent-withdrawal concurrency. This README is not a security certification.

## Getting started

### Requirements

- Node.js compatible with the installed Next.js version.
- npm.
- A Supabase project configured with the PHOTOTHEORY base schema and required policies.
- Git.

### 1. Clone the repository

~~~bash
git clone https://github.com/phototheory/phototheory.git
cd phototheory
~~~

### 2. Install dependencies

~~~bash
npm install
~~~

### 3. Configure environment variables

Create a local \`.env.local\` file in the project root. Use your own Supabase project values:

~~~env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
~~~

The service-role key is server-only. Never expose it through a \`NEXT_PUBLIC_*\` variable, commit it, or share it in screenshots or logs.

For AI face processing, additional server-only variables are required. Do not configure these until a provider and processing environment have been reviewed:

~~~env
FACE_PROCESSING_WORKER_SECRET=
FACE_EMBEDDING_PROVIDER_URL=
FACE_EMBEDDING_PROVIDER_TOKEN=
FACE_EMBEDDING_MODEL_NAME=
FACE_EMBEDDING_MODEL_VERSION=
~~~

The AI variables are not required for ordinary application development unless you are actively testing the face-processing worker.

### 4. Prepare Supabase

The repository currently contains feature-specific face-processing migrations, not a complete bootstrap migration history for every application table, storage policy, and database function.

For an existing development database, apply only migrations that have not already been applied. The face-processing migrations are documented in [docs/ai-face-processing.md](docs/ai-face-processing.md).

Do not assume that applying the face-processing migrations to a blank Supabase project will create the full PHOTOTHEORY schema. Provision and verify the base application schema, extensions, tables, indexes, policies, and storage buckets first.

### 5. Run the development server

~~~bash
npm run dev
~~~

Open [http://localhost:3000](http://localhost:3000).

### 6. Run checks

~~~bash
npx tsc --noEmit
npm test
npm run build
~~~

## Available scripts

| Command | Purpose |
| --- | --- |
| \`npm run dev\` | Start the local development server. |
| \`npm run build\` | Create an optimized production build. |
| \`npm run start\` | Start the production server after building. |
| \`npm test\` | Run the Node.js test suite. |
| \`npm run lint\` | Run ESLint. |

## Repository map

~~~text
phototheory/
├── .github/
│   └── workflows/
│       ├── face-processing-ci.yml       # TypeScript, Node, Python and Docker CI
│       └── face-processing-worker.yml   # Scheduled face-processing worker
├── .vscode/
│   └── extensions.json                 # Recommended editor extensions
├── assets/
│   └── phototheory-workflow.svg        # README workflow illustration
├── docs/
│   └── ai-face-processing.md           # AI face-processing design and operations
├── public/
│   ├── file.svg
│   ├── globe.svg
│   ├── next.svg
│   ├── vercel.svg
│   └── window.svg
├── services/
│   └── face-embedding-provider/
│       ├── scripts/
│       │   └── download-models.sh      # Pinned model download and SHA-256 checks
│       ├── tests/
│       │   └── test_provider.py        # Python provider tests
│       ├── .dockerignore
│       ├── .env.example
│       ├── Caddyfile                   # HTTPS reverse proxy configuration
│       ├── Dockerfile
│       ├── README.md                   # Provider setup and deployment guide
│       ├── app.py                      # FastAPI face detection and embedding API
│       ├── docker-compose.yml
│       └── requirements.txt
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── calendar/
│   │   │   │   ├── events/
│   │   │   │   │   ├── [eventId]/route.ts
│   │   │   │   │   └── route.ts
│   │   │   │   └── route.ts
│   │   │   ├── clients/
│   │   │   │   ├── [clientId]/route.ts
│   │   │   │   └── route.ts
│   │   │   ├── galleries/
│   │   │   │   ├── [galleryId]/
│   │   │   │   │   ├── activity/
│   │   │   │   │   │   ├── export/route.ts
│   │   │   │   │   │   └── route.ts
│   │   │   │   │   ├── clients/
│   │   │   │   │   │   ├── client[Id]/projects/route.ts
│   │   │   │   │   │   └── route.ts
│   │   │   │   │   ├── comments/route.ts
│   │   │   │   │   ├── cover/route.ts
│   │   │   │   │   ├── face-consents/
│   │   │   │   │   │   ├── [subjectRef]/evidence/route.ts
│   │   │   │   │   └── route.ts
│   │   │   │   │   ├── face-processing/
│   │   │   │   │   │   ├── faces/[embeddingId]/route.ts
│   │   │   │   │   │   ├── groups/[groupId]/review/route.ts
│   │   │   │   │   │   ├── jobs/[jobId]/retry/route.ts
│   │   │   │   │   └── jobs/route.ts
│   │   │   │   │   ├── photos/route.ts
│   │   │   │   │   ├── shares/route.ts
│   │   │   │   │   └── route.ts
│   │   │   │   └── route.ts
│   │   │   ├── internal/
│   │   │   │   └── face-processing/worker/route.ts
│   │   │   ├── notifications/
│   │   │   │   ├── [notificationId]/route.ts
│   │   │   │   └── route.ts
│   │   │   ├── photos/
│   │   │   │   ├── [photoId]/
│   │   │   │   │   ├── signed-url/route.ts
│   │   │   │   └── route.ts
│   │   │   │   └── upload/route.ts
│   │   │   ├── projects/
│   │   │   │   ├── [projectId]/
│   │   │   │   │   ├── events/[eventId]/route.ts
│   │   │   │   │   ├── events/route.ts
│   │   │   │   │   ├── schedule/[eventId]/route.ts
│   │   │   │   │   ├── schedule/route.ts
│   │   │   │   │   ├── tasks/[taskId]/route.ts
│   │   │   │   │   ├── tasks/route.ts
│   │   │   │   │   └── route.ts
│   │   │   │   └── route.ts
│   │   │   ├── proofing/
│   │   │   │   ├── export/route.ts
│   │   │   │   └── route.ts
│   │   │   ├── public/shares/[token]/
│   │   │   │   ├── activity/route.ts
│   │   │   │   ├── comments/route.ts
│   │   │   │   ├── favorites/route.ts
│   │   │   │   ├── photos/[photoId]/download/route.ts
│   │   │   │   ├── proofing/route.ts
│   │   │   │   └── route.ts
│   │   │   └── studios/[studioId]/
│   │   │       ├── activity/route.ts
│   │   │       └── members/route.ts
│   │   ├── auth/confirm/route.ts
│   │   ├── dashboard/
│   │   │   ├── calendar/page.tsx
│   │   │   ├── clients/
│   │   │   │   ├── [clientId]/page.tsx
│   │   │   │   └── page.tsx
│   │   │   ├── galleries/
│   │   │   │   ├── [galleryId]/page.tsx
│   │   │   │   └── page.tsx
│   │   │   ├── projects/
│   │   │   │   ├── [projectId]/page.tsx
│   │   │   │   └── page.tsx
│   │   │   ├── proofing/page.tsx
│   │   │   ├── team/page.tsx
│   │   │   ├── test-upload/
│   │   │   │   ├── layout.tsx
│   │   │   │   └── page.tsx
│   │   │   ├── actions.ts
│   │   │   └── page.tsx
│   │   ├── forgot-password/
│   │   │   ├── actions.ts
│   │   │   └── page.tsx
│   │   ├── login/
│   │   │   ├── actions.ts
│   │   │   └── page.tsx
│   │   ├── share/[token]/page.tsx
│   │   ├── signup/
│   │   │   ├── actions.ts
│   │   │   └── page.tsx
│   │   ├── update-password/
│   │   │   ├── actions.ts
│   │   │   └── page.tsx
│   │   ├── favicon.ico
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── calendar/
│   │   │   ├── StudioCalendarWorkspace.tsx
│   │   │   └── page.tsx
│   │   ├── clients/
│   │   │   ├── ClientDetailWorkspace.tsx
│   │   │   └── ClientsWorkspace.tsx
│   │   ├── galleries/
│   │   │   ├── ClientEngagementReport.tsx
│   │   │   ├── GalleriesWorkspace.tsx
│   │   │   ├── GalleryActivityDashboard.tsx
│   │   │   ├── GalleryCommentModeration.tsx
│   │   │   ├── GalleryFaceConsentManager.tsx
│   │   │   ├── GalleryFaceProcessing.tsx
│   │   │   ├── GalleryPhotoGrid.tsx
│   │   │   └── GalleryShareManager.tsx
│   │   ├── layout/
│   │   │   ├── Footer.tsx
│   │   │   └── Header.tsx
│   │   ├── notifications/NotificationCenter.tsx
│   │   ├── projects/
│   │   │   ├── ProjectDetailWorkspace.tsx
│   │   │   ├── ProjectScheduleWorkspace.tsx
│   │   │   ├── ProjectTasksWorkspace.tsx
│   │   │   └── ProjectsWorkspace.tsx
│   │   ├── proofing/ProofingWorkspace.tsx
│   │   ├── public/PublicGallery.tsx
│   │   └── studios/
│   │       ├── StudioActivityDashboard.tsx
│   │       ├── StudioTeamDirectory.tsx
│   │       ├── UpcomingStudioSchedule.tsx
│   │       └── useStudioMemberDirectory.ts
│   ├── lib/
│   │   ├── auth/studio-membership.ts
│   │   ├── calendar/upcoming-schedule.ts
│   │   ├── clients/status.ts
│   │   ├── face-search/
│   │   │   ├── provider.ts
│   │   │   └── validation.ts
│   │   ├── galleries/
│   │   │   ├── photo-pagination.ts
│   │   │   ├── shares.ts
│   │   │   └── upload-progress.ts
│   │   ├── notifications/
│   │   │   ├── calendar-event-assignment.ts
│   │   │   ├── client-created.ts
│   │   │   ├── gallery-created.ts
│   │   │   └── task-assignment.ts
│   │   ├── projects/
│   │   │   ├── query-validation.ts
│   │   │   ├── task-deadlines.ts
│   │   │   └── task-query-validation.ts
│   │   ├── public-gallery/
│   │   │   ├── activity-metadata.ts
│   │   │   ├── activity.ts
│   │   │   ├── rate-limit.ts
│   │   │   ├── request-validation.ts
│   │   │   └── visitor.ts
│   │   ├── studios/members.ts
│   │   └── supabase/
│   │       ├── admin.ts
│   │       ├── client.ts
│   │       ├── proxy.ts
│   │       ├── server.ts
│   │       └── storage.ts
│   └── proxy.ts
├── supabase/
│   └── migrations/
│       ├── 202612280001_assign_face_embeddings_to_groups.sql
│       ├── 202612280002_add_face_processing_core_rpcs.sql
│       ├── 202612280003_harden_face_withdrawal_concurrency.sql
│       ├── 202612280004_limit_claims_to_supported_face_jobs.sql
│       ├── 202612290001_add_face_consent_evidence.sql
│       ├── 202612290002_add_safe_face_job_retry.sql
│       ├── 202612290003_add_face_group_review_state.sql
│       ├── 202612290004_remove_selected_face_embedding.sql
│       ├── 202612290005_allow_reprocessing_removed_face.sql
│       ├── 202612290006_expire_face_consent_cleanup.sql
│       └── 202612290007_reset_face_group_review_on_new_member.sql
├── tests/
│   ├── face-search-provider.test.mjs
│   ├── face-search-validation.test.mjs
│   └── studio-membership.test.mjs
├── .gitignore
├── AGENTS.md
├── eslint.config.mjs
├── next-env.d.ts
├── next.config.ts
├── package-lock.json
├── package.json
├── PROJECT_PROGRESS.md
├── README.md
└── tsconfig.json
~~~


## Development status

PHOTOTHEORY is under active development. The current application includes working studio, client, project, gallery, sharing, proofing, calendar, and activity workflows. The local production build has completed successfully in the current development environment.

The following areas still need implementation, integration, or verification before a broad production launch:

- End-to-end testing of all user journeys and role boundaries.
- Full production security and storage-policy verification.
- Deploying and configuring the implemented Python embedding provider and worker scheduler.
- Commercial licensing and biometric privacy review, representative accuracy evaluation, and live AI face-processing tests for expiry, retry, withdrawal, and deletion.
- Billing, subscriptions, invoices, and expense management.
- Contracts and a complete client portal.
- Production deployment, monitoring, backups, and beta testing.

Features listed as future work should not be interpreted as currently available product functionality.

## Roadmap

- [x] Studio workspace foundation
- [x] Client and project workflows
- [x] Gallery management and private photo storage
- [x] Secure gallery sharing
- [x] Favorites, comments, and proofing workflows
- [x] Gallery activity and engagement reporting
- [x] Calendar and task workflows
- [ ] Complete production security verification
- [x] AI face-processing application workflow and self-hosted Python provider implementation
- [ ] Deploy and configure AI provider and worker scheduler
- [ ] AI face-search end-to-end, accuracy, and privacy validation
- [ ] Contracts and invoices
- [ ] Subscription and billing workflows
- [ ] Production launch and beta programme

## Who is PHOTOTHEORY for?

PHOTOTHEORY is being designed for:

- Wedding and event photographers.
- Portrait and family photographers.
- Independent photographers managing multiple client projects.
- Small photography studios working with a team.
- Studios that need private gallery delivery and structured client feedback.

## Contact

**PHOTOTHEORY**

Photography, intelligently connected.

- Website: [phototheory.in](https://phototheory.in)
- Instagram: [@photo.theoryy](https://www.instagram.com/photo.theoryy/)
- Email: [photo.theoryy@gmail.com](mailto:photo.theoryy@gmail.com)

---

<div align="center">

**Made for the people behind the photographs.**

PHOTOTHEORY · YOUR PHOTOGRAPHY WORKSPACE

</div>
