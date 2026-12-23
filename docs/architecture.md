# CareerLens architecture

## Current runtime

Vite builds static HTML, JavaScript and Tailwind CSS for the configurable Pages path. Hash navigation selects personal records, editable demo (#demo), or the fixed sample dashboard (#sample). Local workflows require no service calls. Direct advertisement retrieval and OpenRouter requests are optional user-initiated operations.

- `src/app` selects the view. The original sample dashboard is loaded on demand and uses Recharts and Fuse.js. Personal workspace startup does not load charts, extraction, portability or email adapters.
- `src/features/workspace` presents the board, table, filters, reminders and native dialog. Zustand shares layout state. The query module provides deterministic search, inclusive date filtering and sorting. Reminders use the local calendar and exclude closed statuses. Table pages show up to 100 records and Kanban lanes initially show 50 cards with a Show more control. Search, filter, bulk selection and exports still operate on the entire filtered result.
- `src/domain/application.ts` defines Zod schemas, inferred types and the ApplicationRepository contract. The version 1 schema remains for migration and the sample dashboard.
- `src/domain/service.ts` validates drafts, checks duplicates, records edits and status transitions, and implements undo.
- `src/data/local.ts` implements IndexedDBApplicationRepository. Reads validate both stores. Mutations plan against a snapshot inside a read-write transaction, then write records and events together. A failed write rolls back. Stale record comparisons reject conflicting edits, including restores that reuse timestamps. Writes validate application and activity relationships before storing them.

## Persistence

Dexie owns `careerlens:applications` and `careerlens:demo`. The demo seeds only when its database is first created. Pages projects on one origin share a storage boundary. Namespacing avoids accidental collisions but cannot isolate data from other scripts on that origin. Clearing browser data can remove records.

Version 1 indexes applications by ID and submission date. Version 2 adds a status index and activities indexed by ID and application ID. Its upgrade validates legacy records, retains IDs and dates, maps stage to status, and records migration time as the first tracked timestamp. Missing values remain absent. Version 3 adds a settings store for portable workspace preferences and minimal email-match identifiers. Version 4 removes embedded HTTP Basic Auth credentials from previously stored job URLs and URL provenance, preserving application IDs, status, timestamps and history. Future migrations should append a version and test rollback.

All statuses support arbitrary transitions. Undo writes a compensating status transition. Deletion removes related events. The latest undo callback retains the deleted record and history in memory until another successful write, refresh or workspace switch. Restoration adds a timeline event.

## Portability

The portability feature uses Papa Parse for CSV and Zod for full JSON validation. Preview decisions are applied through the repository transaction after checking the snapshot is unchanged. Versioned JSON restores application IDs, history, preferences and minimal email-match records. See [data portability](data-portability.md) for the file schemas and restore semantics.

## Advertisement extraction

The shared extractor in `src/domain/job-extraction.ts` runs structured metadata parsing, deterministic text rules and optional OpenRouter assistance in sequence. Candidates are validated and displayed in the existing application form with field-level provenance. Reviewed values are saved through ApplicationService. The optional provenance property is backward compatible with existing records and is included in JSON backups and CSV. See [job extraction](job-extraction.md) for details.

## Optional browser extension

The separate `extension/` application has its own Manifest V3, Vite build and popup. It imports the shared domain schemas, capture format and local extraction service from `src/domain`. Its injected capture function is self-contained for browser script serialization. It has no access to web app storage. Versioned JSON file and clipboard transfer are validated by both ends, and the application confirms before saving. The web and extension builds remain independently deployable. See [browser extension](browser-extension.md).

## Optional email integration

The shared email domain classifies and matches recruitment messages locally. A status regression, closed status or email predating a recorded status change requires explicit additional confirmation. Manual messages may omit the received date when it is unknown. Demo, manual, Gmail and Outlook providers implement the same interface. Gmail uses GIS token authorisation; Outlook uses MSAL Browser and a dedicated static redirect bridge, with its adapter loaded only when Outlook sign-in is prepared. A session sync engine tracks bounded per-provider cursors, handles pagination and deduplication, and retains only suggested updates in memory. Approved updates, generic activity entries and minimal message references are written transactionally. Optional email synchronisation preferences extend the backward-compatible portable state. See [email integration](email-integration.md).

## Analytics

The analytics feature derives a unique-record cohort from the validated local snapshot and indexes activity history by application ID. Aggregations and skill matching are independent of React. The dashboard memoises cohort facts, report data and per-vacancy skill extraction. Skill profile labels are an optional backward-compatible property of portable state. CV text is not stored. Charts, accessible tables and CSV reports share the filtered results. See [analytics methodology](analytics-methodology.md).

## Input and integration boundaries

Treat all external content as data. Keep unknown fields unset, show evidence with proposed updates and allow rejection. Prefer local rules for capture and email classification. Future provider adapters must work within browser capabilities, request minimal permissions and disclose what leaves the device. Keep manual workflows available when providers are disabled or unavailable.

## Release and static hosting

The GitHub Actions workflow validates the locked npm installation, lint, formatting, types, unit/integration tests, and both browser suites before uploading the Pages build and unpacked extension artifact. The Pages deployment job runs on main after verification. Vite builds with the configured Pages base path. Browser tests serve the built files from that exact prefix using a file-only local test server with no route fallback. Hash routes, the separate OAuth redirect entry point and the privacy page work as static files. The local test server is development tooling only. No deployed process, Worker bundle or credentials are needed to run the core application.
