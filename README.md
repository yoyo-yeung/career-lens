# CareerLens

A local-first job application manager for the browser. No server logic, accounts, extensions, mailbox access or API keys are required.

## Track applications

- Choose **Add application** to enter a company and job title. New records default to Saved. Dates, salary, skills, working arrangements, sources, notes, tags and CV versions are optional.
- Open a company or role to edit details and review its timeline. A matching URL, company and role, or company and job reference triggers a duplicate warning.
- Drag cards between board columns or use the status dropdown with a keyboard. All eleven statuses are available in any order. Jump directly to a column or use the arrow buttons. In Table, choose a heading to sort and use page controls for large lists. Board columns show their total count and allow more cards to be opened on demand.
- Search by company, role, tag, skills, source, location, reference, CV version or notes. Combine sidebar filters and an inclusive application date range. On mobile, open the sliders icon for navigation and filters.
- Select visible records to change status or CV version together, or delete them. Undo reverses the latest status change or restores a deletion with its history. Undo lasts until another successful write, workspace switch or reload. Other edits made alongside a status change remain saved.
- Follow-ups due lists open applications with dates today or earlier according to the local calendar while the app is open. Clear or reschedule the date to dismiss a reminder.

## Data and demo

Personal records live in IndexedDB for this browser profile and origin and survive refreshes. Clearing site data can remove records. Open **Import / export** to transfer records using CSV or migrate complete workspace state with a JSON backup.

**Try demo data** opens a separate editable fictional board. **Sample dashboard** displays the fixed analytics example.

## Extract a job advertisement

Open **Extract job advertisement** to paste an ad, import JobPosting JSON-LD or attempt direct URL retrieval. Local extraction needs no API key. Optional OpenRouter assistance requires explicit consent and a user-supplied key, and offers verified free models. Review and correct extracted fields before saving. See [extraction methods and limitations](docs/job-extraction.md).

## Optional browser extension

Build the Chrome/Edge Manifest V3 extension with `npm run build:extension`, then load `extension/dist/` as an unpacked extension. Capture the active posting, preview it, and transfer a validated JSON file or copied capture to the app. See [browser extension instructions](docs/browser-extension.md).

## Application analytics and skills

Choose **View analytics** for history-based performance metrics, salary and location distributions, and required/desirable skill analysis. Filter by date and category, maintain a self-declared skill profile or scan CV text locally for unconfirmed keywords, and export the filtered report as CSV. See [analytics methodology](docs/analytics-methodology.md) for metric definitions, denominators and limitations.

## Optional email integrations

Open **Email updates** to paste recruitment email text, use fictional demo messages or connect a configured Gmail/Outlook test mailbox. All classification and matching runs locally, and updates require review. Updates that could regress a status or arrive out of order require additional confirmation. Try the fictional advertisement and fictional email example together to exercise the local workflow. See [email integration setup](docs/email-integration.md) and [privacy policy](public/privacy.html).

## Import, export and backup

- Export all, selected or filtered applications, download a blank CSV template or export activity history. Sensitive CSV columns can be excluded.
- Import CSV with automatic/manual mapping, date and salary normalisation, validated previews and per-row conflict decisions.
- Download a complete versioned JSON backup and restore by merging application IDs or replacing the workspace with explicit confirmation.

See [data portability](docs/data-portability.md) for the stable schema, escaping, duplicate rules and restoration behaviour.

## Run locally

Use Node 22.18 or newer in the Node 22 line and npm. With nvm, run `nvm install` from the project root.

```sh
npm install
npm run dev
```

Open [CareerLens](http://localhost:5173/career-lens/) or use the address Vite prints.

## Check changes

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

Use `npm run format` to apply Prettier. The browser suite builds and serves the static app on port 4173 and checks desktop and mobile layouts.

## GitHub Pages

Run `npm run build` and publish the contents of `dist/` as the Pages artifact. The default project path is `/career-lens/`. For a different repository use `PAGES_BASE=/my-repo/ npm run build`. Set the same variable for preview and browser tests. Use `/` for a root site. No runtime server logic or secrets are required.

See [architecture](docs/architecture.md), [roadmap](ROADMAP.md), [implementation review](docs/implementation-review.md) and [contributor guidance](AGENTS.md).
