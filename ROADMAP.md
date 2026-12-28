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
- [ ] Support pasted text and HTML with safe extraction and review.
- [x] Implement validated CSV import/export and JSON backup/restore in Settings.
- [x] Test CRUD, persistence, validation, sorting, filtering, duplicate detection, rollback and undo.
- [x] Add guided CSV column mapping, normalization, duplicate review, selected/filtered exports, activity export and template.
- [x] Add versioned JSON merge and replace restoration, portable preferences and permitted email match metadata, backup reminders, and transactional recovery tests.
- [x] Test the additive database migration and complete CSV/JSON round trips.
- [ ] Test future migrations as the data model evolves.

## Milestone 2 — Email updates

- [ ] Import user-provided recruitment messages and retain original source content.
- [ ] Identify possible updates and rank matches with Fuse.js.
- [ ] Provide a review queue for uncertain matches and status changes.
- [ ] Evaluate optional browser-safe email provider integrations.

## Milestone 3 — Analytics

- [ ] Derive application volume, status distribution and response trends.
- [ ] Define metrics for application funnel and response rates.
- [ ] Create accessible Recharts visualisations, filters and empty states.

## Milestone 4 — Optional AI assistance

- [ ] Design an opt-in adapter for explicitly selected job or email content.
- [ ] Validate AI responses and preserve generated content separately.
- [ ] Support transient credentials and handle provider errors.
- [ ] Maintain full credential-free core workflows.

## Milestone 5 — Portfolio release

- [ ] Verify complete workflows, mobile layout and accessibility.
- [ ] Test backup recovery and GitHub Pages subpath deployment.
- [x] Add a credential-free demo experience using clearly labeled example data.
- [ ] Complete user documentation and portfolio presentation.
