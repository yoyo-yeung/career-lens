# CareerLens roadmap

## Milestone 0 — Project foundation

- [x] React, TypeScript strict mode, Vite and Tailwind setup.
- [x] Responsive shell with five application sections and data management entry.
- [x] ESLint, Prettier, Vitest, React Testing Library and Playwright configuration.
- [x] Static deployment configuration for GitHub Pages.
- [x] Architecture, repository instructions and preliminary documentation.

## Milestone 1 — Local application management

- [x] Establish Zod domain schemas, flexible statuses and activity sources.
- [x] Create the versioned Dexie database and repositories.
- [x] Build application table, Kanban board, manual capture, detail, edit, history, search and filters.
- [x] Add follow-ups, notes, tags, duplicate warnings, bulk updates and undo.
- [x] Support pasted text and HTML, JobPosting JSON-LD and versioned extension captures with safe extraction and review.
- [x] Build the optional Manifest V3 Chrome/Edge extension with active-tab capture, preview, clipboard and JSON file transfer, and synthetic fixture tests.
- [x] Implement validated CSV import/export and JSON backup/restore in Settings.
- [x] Test CRUD, persistence, validation, sorting, filtering, duplicate detection, rollback and undo.
- [x] Add guided CSV column mapping, normalization, duplicate review, selected/filtered exports, activity export and template.
- [x] Add versioned JSON merge and replace restoration, portable preferences and permitted email match metadata, backup reminders, and transactional recovery tests.
- [x] Test the additive database migration and complete CSV/JSON round trips.
- [ ] Test future migrations as the data model evolves.

## Milestone 2 — Email updates

- [x] Import pasted recruitment messages and safe .eml text, retaining only review metadata and hashed identifiers.
- [x] Deterministically classify recruitment messages and rank candidate applications with exact, thread, date, sender and Fuse.js similarity evidence.
- [x] Provide a review queue with explicit confirmation, edited status, dismissal, unmatched acknowledgement creation, duplicate detection and chronology guards.
- [x] Evaluate classification and matching on labelled fictional fixtures, and test transactional persistence and desktop/mobile workflows.
- [x] Keep the public demo credential-free with manual email imports and fictional examples. Earlier connected mailbox adapters were removed.

## Milestone 3 — Analytics

- [x] Derive application volume, historical response and outcome trends.
- [x] Define cohort denominators, historical milestones, response timing and sample counts.
- [x] Create accessible Recharts visualisations, salary and employment distributions, skill analysis, filters and empty states.
- [x] Add an actionable dashboard, quick scheduling, saved filters, contact reuse, duplicate evidence and keyboard shortcuts.

## Milestone 4 — Optional AI assistance

- [x] Implement opt-in OpenRouter adapter for explicitly selected job advertisement text; verify free models and local fallback.
- [x] Add independent local/AI extraction and disabled/local/AI summarisation, with evidence and original-source preservation.
- [x] Validate AI responses and preserve generated content separately.
- [x] Support transient credentials and handle provider errors, cancellation and timeouts.
- [x] Maintain full credential-free core workflows and test all processing configurations.

## Milestone 5 — Portfolio release

- [x] Verify core workflows, keyboard shortcuts and desktop/mobile Chromium layouts.
- [ ] Perform broader browser and assistive-technology accessibility testing.
- [x] Test backup recovery and production assets under a GitHub Pages-style repository subpath.
- [x] Add a credential-free demo experience using clearly labeled example data.
- [x] Document the implementation audit, security fixes, performance measurements and validation in [Implementation review](docs/implementation-review.md).
- [x] Add an explicit fictional workspace loader and isolate fictional email reviews from real applications.
- [x] Prepare pull-request validation, main-branch Pages deployment, tested extension packaging and an MIT licence.
- [x] Provide an in-app extension ZIP download and Chrome/Edge installation instructions on the demo dashboard, in Settings and in the extension import workflow.
- [x] Capture actual production screenshots and document the credential-free demo, architecture, limitations and release status.
- [x] Run clean installation, lint, formatting, type checks, 77 unit/integration tests, 24 static-production browser tests and 7 extension browser tests; verify the release extension archive.
- [ ] Verify live GitHub Pages deployment after repository configuration.
- [ ] Broaden the accessibility and cross-browser evidence, profile large workloads and maintain dependencies.
