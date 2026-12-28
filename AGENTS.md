# CareerLens repository instructions

CareerLens is a professional portfolio project for everyday job search management. It captures advertisements, tracks applications, identifies recruitment email updates and analyses progress.

## Architecture constraints

- Keep the application entirely client-side and deployable as static assets on GitHub Pages, including repository subpaths.
- Never introduce a backend, serverless function, hosted database or CORS proxy.
- Require no authentication or API keys for the core application or public demo.
- Do not rely on fetching arbitrary job website URLs. Accept user-provided text, HTML and supported files.
- Keep all application records locally stored in IndexedDB. CSV import/export and JSON backup/restore are mandatory product capabilities.
- Keep AI and email integrations optional, explicitly initiated and functional only with user consent. Core workflows must remain credential-free.
- Use application-specific database names and storage keys. GitHub Pages repository paths on the same origin do not provide browser security isolation.
- Keep credentials out of persistent application records, backups, exports, source control and built assets. Never embed keys in Vite environment variables or client bundles.

## Technology

Use React, TypeScript strict mode, Vite, Tailwind CSS, Dexie.js, IndexedDB, Zustand, Zod, Papa Parse, Fuse.js, Recharts, Lucide icons, Vitest, React Testing Library, Playwright, ESLint, Prettier and npm. Add other dependencies only when necessary.

## Boundaries and data handling

- Separate UI, domain logic and persistence. Keep business rules independent of UI and reusable.
- Prefer simple, maintainable implementations and avoid duplicated business logic.
- Treat imported HTML, emails, CSV files and AI responses as untrusted input. Validate external data with runtime schemas; render untrusted content as text and avoid executing or inserting raw HTML.
- Never fabricate extracted job data. Represent unavailable fields explicitly and allow the user to correct extracted information.
- Preserve original source content separately from generated or normalized data.
- Prevent spreadsheet formula injection when exporting CSV.
- Use versioned schemas and migrations for persisted data and JSON backups. Validate imports before writing and use transactions for multi-record changes.
- Keep navigation organized around Dashboard, Applications, Email updates, Analytics and Settings. Make data management accessible from Settings.

## Development

Use the npm scripts for development, linting, type checking, tests, formatting and production builds. Verify relevant checks before completing changes. Maintain accessible responsive UI and the architecture and roadmap documents as the project evolves.

The initial milestone is a project scaffold and application shell. Implement product features in subsequent milestones.
