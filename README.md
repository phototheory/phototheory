<div align="center">

<img src="https://raw.githubusercontent.com/phototheory/phototheory/feature/ai-face-processing/assets/phototheory-workflow.svg" alt="PHOTOTHEORY studio workflow" width="100%" />

# PHOTOTHEORY

### Your photography workspace.

**Photography, intelligently connected.**

A studio workspace for managing clients, projects, galleries, photo delivery, client proofing, and day-to-day operations without losing sight of the details.

<p>
  <a href="https://phototheory.in"><strong>Website</strong></a> ·
  <a href="https://www.instagram.com/photo.theoryy/"><strong>Instagram</strong></a> ·
  <a href="mailto:photo.theoryy@gmail.com"><strong>Contact</strong></a>
</p>

![Next.js](https://img.shields.io/badge/Next.js-16.5.3-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Backend-3FCF8E?logo=supabase&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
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

**Important:** AI face search is not yet a generally available, production-ready feature. A commercially approved embedding provider, worker scheduling, provider-side retention/deletion verification, and end-to-end operational testing are still required. The first implementation does not perform automatic gallery-wide face detection and does not include client selfie search.

## Product principles

| Principle | What it means |
| --- | --- |
| Photographer-first | The workflow should support the way studios actually organise shoots and deliver photographs. |
| Client clarity | Sharing, selections, feedback, and delivery should be straightforward for clients. |
| Privacy by design | Private storage, access checks, controlled sharing, and explicit consent for biometric processing. |
| Connected workflow | Client, project, gallery, and proofing work should relate to one another. |
| Thoughtful design | A calm, editorial workspace that keeps the focus on the photography. |

## How the application is built

PHOTOTHEORY uses a modern full-stack web architecture.

| Layer | Technology |
| --- | --- |
| Web application | Next.js App Router |
| UI | React |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Authentication and data | Supabase |
| Server-side Supabase integration | Supabase SSR |
| Image processing | Sharp |
| Face embeddings | Configurable external provider, not yet production-configured |
| Vector storage | pgvector with 512-dimensional embeddings for the face-search feature |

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

The face-processing path is an in-development capability and requires provider and scheduler configuration before it can be used operationally.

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
├── docs/
│   └── ai-face-processing.md
├── src/
│   ├── app/
│   │   ├── api/          # Application API routes
│   │   ├── auth/         # Authentication callback
│   │   └── dashboard/    # Studio workspace pages
│   ├── components/       # Product UI components
│   └── lib/              # Shared application and Supabase logic
├── supabase/
│   └── migrations/       # Versioned feature migrations
├── assets/
│   └── phototheory-workflow.svg
├── package.json
└── README.md
~~~

## Development status

PHOTOTHEORY is under active development. The current application includes working studio, client, project, gallery, sharing, proofing, calendar, and activity workflows. The local production build has completed successfully in the current development environment.

The following areas still need implementation, integration, or verification before a broad production launch:

- End-to-end testing of all user journeys and role boundaries.
- Full production security and storage-policy verification.
- AI embedding provider selection, commercial licensing review, provider integration, and worker scheduling.
- AI face-processing end-to-end, expiry, retry, and deletion tests.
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
- [ ] AI face-processing provider and scheduler integration
- [ ] AI face-search end-to-end validation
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
