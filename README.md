# CareerLens

CareerLens is a local-first job application management assistant for tracking opportunities, reviewing recruitment updates and understanding job search progress. It is designed as a practical software engineering portfolio project.

## Current status

CareerLens supports credential-free application tracking with a sortable table and Kanban board, search and filters, status history, notes, tags, follow-up dates, duplicate warnings, bulk status changes and undo. Records stay in IndexedDB across refreshes. Light and dark themes and responsive layouts are available.

Open Applications to add a job or load explicitly labelled fictional examples. Select a role to view its details and activity history. Settings provides guided CSV import with mapping, validation and duplicate review, all-record and activity exports, a blank template, versioned JSON merge or explicitly confirmed replace restoration, backup reminders and demo data loading. Export filtered or selected records from Applications. See [Data portability](docs/data-portability.md) for formats and restoration behavior. Undo is available for the latest tracker change during the current visit to Applications.

Capture advertisements manually, from pasted text or HTML, JobPosting JSON-LD, or the optional Chrome/Edge browser extension. Build and install it locally with the [browser extension guide](docs/browser-extension.md). Local extraction and optional OpenRouter processing provide editable suggestions and independently optional summaries. See [Job extraction](docs/job-extraction.md). Open Email updates to classify pasted recruitment messages and .eml exports locally, review ranked application matches and confirm status changes. Fictional demonstration emails are available. See [Email classification](docs/email-classification.md). Email review uses manual imports and fictional examples with no connected mailbox. See [Privacy](docs/privacy.md). Dashboard and Analytics provide daily follow-up queues, historical response and conversion metrics, salary distributions, employment breakdowns and a local skill profile. See [Analytics methodology](docs/analytics-methodology.md).

## Getting started

Prerequisites are Node.js 20.19+, 22.13+, or 24+ (supported release lines) and npm.

```sh
npm install
npm run dev
```

Open the URL printed by Vite. The application requires no credentials.

## Development commands

| Command                   | Purpose                                                         |
| ------------------------- | --------------------------------------------------------------- |
| `npm run dev`             | Start Vite development server                                   |
| `npm run build`           | Type-check and build static assets into `dist/`                 |
| `npm run preview`         | Preview the production build                                    |
| `npm run typecheck`       | Run TypeScript strict type checking                             |
| `npm run lint`            | Run ESLint                                                      |
| `npm run format`          | Format repository files                                         |
| `npm run format:check`    | Check formatting                                                |
| `npm test`                | Run Vitest tests                                                |
| `npm run test:watch`      | Watch unit tests                                                |
| `npm run build:extension` | Build the unpacked Chrome/Edge extension into `extension/dist/` |
| `npm run test:extension`  | Build and test the extension with local browser fixtures        |
| `npm run test:e2e`        | Test the production build at `/career-lens/` on desktop/mobile  |

Install browsers before the first end-to-end run:

```sh
npx playwright install chromium
npm run test:e2e
```

## Deployment

CareerLens builds to static assets and uses relative Vite asset paths to support GitHub Pages repository URLs. In the repository's Settings → Pages, select GitHub Actions as the source. The included workflow builds and tests the application on pushes to `main` and deploys `dist/`. It can also be triggered manually.

## Architecture and roadmap

The app uses React, TypeScript, Vite and Tailwind. The stack includes Dexie for IndexedDB persistence, Zustand for UI state, Zod for external input validation, Papa Parse for CSV, Fuse.js for matching, Recharts for visualisation and Lucide icons.

See [Architecture](docs/architecture.md), [Roadmap](ROADMAP.md), [Implementation review](docs/implementation-review.md) and [repository instructions](AGENTS.md).

The core application keeps application records in local browser storage and supports CSV import/export and JSON backups. AI processing is optional, and email review is entirely local.
