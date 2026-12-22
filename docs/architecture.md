# CareerLens architecture

## Current runtime

Vite builds HTML, JavaScript and Tailwind CSS for a configurable Pages path. React switches views in memory, so refreshes require no route rewrites. The dashboard uses Recharts and the application list uses Fuse.js. The runtime makes no service calls.

- `src/app` composes the demo repository and views. Zustand holds the reporting window. Search and status belong to the list component.
- `src/domain` defines the application schema and asynchronous repository contract. Zod validates calendar dates and stages. The current model covers submitted applications with known roles, companies and dates. Incomplete captures will need a draft model.
- `src/data` provides deterministic sample records and a separate read-only Dexie adapter. The demo never opens the personal database. Repositories return newest submissions first.
- `src/features/overview` derives weekly counts and current status from the same submission window. Weeks use UTC calendar dates and include the displayed end date. Interviews and offers count current stages, not historical transitions.
- `src/features/applications` presents recent rows or searches and filters the selected period.

## Persistence and portability plan

Dexie owns the IndexedDB database `careerlens:applications`. Version 1 indexes applications by ID and submission date. Pages projects on one origin share a storage boundary. Namespacing avoids accidental collisions but cannot isolate data from other scripts on that origin. Clearing browser data can remove local records.

Before enabling personal records, add validated repository mutations and migration tests. Keep provenance with each imported value and preserve manual corrections. Use Papa Parse for CSV with a mapping preview, row errors, duplicate review and spreadsheet formula safeguards. CSV is for interchange. Versioned JSON must round-trip all user data including IDs, history, settings and provenance. Exclude credentials. Validate and migrate a backup before confirmation and transactional restore. Test rollback on failure.

## Input and integration boundaries

Treat all external content as data. Keep unknown fields unset, show evidence with proposed updates and allow rejection. Prefer local rules for capture and email classification. Future provider adapters must work within browser capabilities, request minimal permissions and disclose what leaves the device. Keep manual workflows available when providers are disabled or unavailable.
