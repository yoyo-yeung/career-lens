# CareerLens architecture

## Scope and deployment

CareerLens is a static React single-page application with a relative Vite base path for GitHub Pages repository URLs. Navigation switches views in memory. IndexedDB is the system of record, and all core workflows execute locally without accounts, API credentials or remote services.

## Application layers

| Layer                            | Responsibility                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| UI (`src/features/`)             | Application table, board, accessible drawer, data management and feedback                         |
| State (`src/state/`)             | Zustand navigation and transient workspace state                                                  |
| Domain (`src/domain/`)           | Zod schemas, application service, search, filtering, sorting, duplicate detection and portability |
| Persistence (`src/persistence/`) | Repository interface, Dexie implementation, migrations and atomic writes                          |
| Integrations                     | Optional OpenRouter job adapter behind explicit user actions                                      |

## Data model and history

`JobApplication` contains a stable ID, company, title, optional job metadata, preserved original description, optional generated summary, salaries, skills, application status, contacts, deadlines, follow-ups, notes, tags and timestamps. Optional interview dates, assessment deadlines and personal salary units support daily scheduling and analytics. Missing fields remain optional. Only company and title are required for manual creation; status defaults to Saved. The eleven statuses can change in any order.

`ApplicationActivity` records the application ID, event type, source, description, timestamp and previous/new status when applicable. Creation, editing, status changes, deletion and undo create activity records. The service commits all affected records and events in a single transaction. Optimistic concurrency checks prevent stale edits from replacing newer data. Deletion marks records with a timestamp and retains their history. The latest successful tracker change can be undone from the notification during the current visit to Applications. Undo appends an activity and restores the earlier record state.

Fictional demo records have stable, reserved IDs and explicit labels. Repeated loading skips existing IDs, including previously deleted demo records. A dashboard action loads sample vacancies and email reviews. Sample advertisement capture marks the resulting application as fictional, and fictional email matching/confirmation is restricted to fictional applications.

## Local storage and migration

The application uses the namespaced `careerlens-db` IndexedDB database and migrates the legacy `careerlens:theme` local storage preference into IndexedDB. GitHub Pages repository paths on the same origin share browser storage access; namespacing prevents accidental collisions.

Database version 1 establishes the applications and activities tables. Version 2 adds preferences and email matching metadata. Version 3 adds a separate email review table for deduplication, matching evidence and confirmed decisions without modifying or deleting existing records. Version 4 removes recognizable authentication values from existing structured vacancy URLs in a transactional upgrade, preserving other fields and history. Preserve released schema declarations when adding subsequent versions. Add a new Dexie version with a transactional upgrade callback for data transformations, validate transformed records, and test upgrades against existing data. Storage errors are shown to the user, and transactions roll back incomplete writes.

JSON backup version 2 contains all records (including deleted records), activity history, preferences, permitted email matching metadata and optional email review records. Version 1 remains readable. Restore offers a non-overwriting merge or explicitly confirmed replace in one transaction. CSV format version 2 supports stable field headers, aliases, explicit mappings, preview, validation and duplicate review. CSV export neutralizes spreadsheet formulas while native round trips reverse the escape. See [Data portability](data-portability.md) for the complete format and workflows.

## Input and integrations

Original advertisements can be entered manually, pasted as text or inert HTML, or imported as JobPosting JSON-LD or versioned extension capture JSON. Structured values take priority over rule-based and optional OpenRouter suggestions. Extraction evidence and summary methods are retained alongside the original source. The optional Manifest V3 extension in `extension/` uses a one-shot isolated active-tab script and transfers allowlisted, validated JSON via clipboard or local file. The extension and website are separate static builds with separate origins and no shared database. See [Job extraction](job-extraction.md) and the [browser extension guide](browser-extension.md) for capture formats and installation.

Email updates use user-supplied pasted messages and .eml files. A deterministic classifier and Fuse.js-assisted matching present suggestions for explicit review. Only hashed message identifiers, minimal evidence, decisions and links are persisted. Confirmed email activities and status updates are transactional, with chronology guards. See [Email classification](email-classification.md). Email review has no mailbox connection or synchronisation. Earlier mailbox-derived review metadata remains supported by the persisted schema and version 2 backup format. No database migration or deletion is required.

Optional AI extraction and independently selected summarisation operate on explicitly consented job advertisement text. OpenRouter catalog pricing and availability are verified before free-model requests; local fallback handles provider failures. AI output passes Zod validation and user review. Credentials remain transient in memory and excluded from persistent records, backups, build assets and source control.

## Analytics and productivity

A local domain aggregation derives cohorts and unique historical milestones from application records, activities and confirmed email reviews. Dashboard queues use a focused read transaction over applications and pending email reviews and link to application filters and individual records. Application tables render 100 records per page while filtering and exports continue to use the full result set. Applications, Email updates, Settings modules and analytics charts load when their respective views are opened. The OpenRouter adapter loads when explicitly requested. Skill aliases, CV text mention extraction and matching execute locally; only explicitly confirmed personal skills are persisted. Saved filters and skill profiles are additive workspace preferences, carried by JSON backup version 2. See [Analytics methodology](analytics-methodology.md).

## Testing

Vitest uses fake IndexedDB to exercise repository persistence, validation, CRUD, bulk status changes, rollback, undo, duplicate detection, filtering, sorting, demo data and portability. React Testing Library tests navigation and data-management controls. Playwright covers desktop and mobile Chromium workflows against production assets served at a repository subpath, including reload persistence and activity history. The Pages deployment workflow runs this suite and the extension browser suite.
