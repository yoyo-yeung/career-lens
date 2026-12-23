# CareerLens architecture

## Current runtime

Vite builds static HTML, JavaScript and Tailwind CSS for the configurable Pages path. Hash navigation selects personal records, editable demo (#demo), or the fixed sample dashboard (#sample). The runtime makes no service calls.

- `src/app` selects the view. The original sample dashboard uses Recharts and Fuse.js.
- `src/features/workspace` presents the board, table, filters, reminders and native dialog. Zustand shares layout state. The query module provides deterministic search, inclusive date filtering and sorting. Reminders use the local calendar.
- `src/domain/application.ts` defines Zod schemas, inferred types and the ApplicationRepository contract. The version 1 schema remains for migration and the sample dashboard.
- `src/domain/service.ts` validates drafts, checks duplicates, records edits and status transitions, and implements undo.
- `src/data/local.ts` implements IndexedDBApplicationRepository. Reads validate both stores. Mutations plan against a snapshot inside a read-write transaction, then write records and events together. A failed write rolls back. Stale timestamps reject conflicting edits.

## Persistence

Dexie owns `careerlens:applications` and `careerlens:demo`. The demo seeds only when its database is first created. Pages projects on one origin share a storage boundary. Namespacing avoids accidental collisions but cannot isolate data from other scripts on that origin. Clearing browser data can remove records.

Version 1 indexes applications by ID and submission date. Version 2 adds a status index and activities indexed by ID and application ID. Its upgrade validates legacy records, retains IDs and dates, maps stage to status, and records migration time as the first tracked timestamp. Missing values remain absent. Future migrations should append a version and test rollback.

All statuses support arbitrary transitions. Undo writes a compensating status transition. Deletion removes related events. The latest undo callback retains the deleted record and history in memory until another successful write, refresh or workspace switch. Restoration adds a timeline event.

## Portability plan

Use Papa Parse for CSV with a mapping preview, row errors, duplicate review and spreadsheet formula safeguards. Versioned JSON must round-trip all user data including IDs, history, settings and provenance. Exclude credentials. Validate and migrate a backup before confirmation and transactional restore. Test rollback on failure.

## Input and integration boundaries

Treat all external content as data. Keep unknown fields unset, show evidence with proposed updates and allow rejection. Prefer local rules for capture and email classification. Future provider adapters must work within browser capabilities, request minimal permissions and disclose what leaves the device. Keep manual workflows available when providers are disabled or unavailable.
