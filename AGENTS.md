# Working on CareerLens

## Product constraints

- Keep the application entirely client-side and deployable as static files on GitHub Pages under a configurable subpath. No custom backend, serverless functions or hosted database.
- Keep records local. Keep the public demo usable without accounts, keys, mailbox access or a browser extension. Isolate samples from personal data.
- Treat CSV import/export and complete JSON backup/restore as required product features. Keep both formats in scope as the schema evolves.
- Gmail, Outlook and OpenRouter are optional. Isolate each behind a replaceable adapter. Require explicit user control over external data transfers. Never ship private credentials in source, Vite variables, fixtures or built assets.

## Implementation

- Use strict TypeScript, React and Tailwind. Organise by feature under src/features. Keep rendering separate from pure domain operations and repository implementations. Reserve Zustand for shared UI state.
- Define domain types through shared Zod schemas. Access IndexedDB through repository interfaces and Dexie. Prefix browser storage identifiers with careerlens: and version migrations.
- Treat job ads, files, email, AI output and stored values as untrusted. Validate at boundaries, render plain text, preserve provenance and keep unknown values absent. Never fabricate job details. Prefer deterministic processing and require user review before applying inferred changes.
- Use npm and commit the lockfile. Introduce dependencies and abstractions only for concrete needs. Keep paths relative to the Vite base.
- Cover domain logic with Vitest, interactions with React Testing Library and key flows with Playwright at both viewport sizes. Run lint, format:check, typecheck, test and test:e2e through npm before handoff. Update the roadmap and architecture when scope changes.
