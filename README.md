# CareerLens

**A local-first job search workspace.** Track vacancies, turn advertisements into application records, review recruitment emails, and understand your search performance. CareerLens runs entirely in the browser using IndexedDB, with no account or backend required.

![CareerLens fictional application board](docs/screenshots/board.png)

## Try the demo

The public Pages address is intended to be `https://yoyo-yeung.github.io/career-lens/`. It returned HTTP 404 when checked on 23 December 2026. Local installation below provides the complete demo while publication is pending.

1. Choose **Try demo data** (or open `#demo` directly) for an editable fictional workspace with 22 vacancies, eight companies, eleven recruitment stages, sample descriptions, salary ranges and dated activity histories. Company names are illustrative; the vacancies, salaries and recruitment outcomes are fictional.
2. Move a card to another stage or change it using the status control. Open the details and inspect its timeline. Try table sorting, filtering, bulk changes and undo.
3. Choose **Extract job advertisement**, use the fictional advertisement and review the detected fields before saving.
4. Choose **Email updates** and select the Demo provider. Load fictional acknowledgement, review, interview, assessment, rejection and ambiguous matching messages. Inspect the evidence, choose a matching application and approve or dismiss the suggestion. The manual fictional email example matches the fictional advertisement in step 3.
5. Open **View analytics** to see performance and skill gaps. Try a category filter, enter a skill profile and export the report.
6. Choose **Import / export** to download CSV or JSON, then preview an import. Demo edits and backups remain separate from personal records. **Return to personal workspace** opens your own data.

The fixed **Sample dashboard** provides a separate illustrative overview. No live mailbox, AI key or extension is needed for any of these steps.

## Features

| Area                   | Capabilities                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application management | Kanban, searchable sortable table, eleven non-linear statuses, detail panels, notes, tags, CV versions, salary, follow-up reminders, duplicate warnings, bulk changes and undo. |
| Job capture            | JobPosting JSON-LD, pasted text, supported URL retrieval, optional free-model AI assistance and evidence-based review.                                                          |
| Email review           | Local deterministic classification, application matching, ambiguous-match resolution, approval, history and optional read-only Gmail/Outlook.                                   |
| Data portability       | CSV all/selected/filtered export, column mapping, validation, conflicts, separate activity CSV and versioned JSON backup/restore.                                               |
| Analytics              | History-based outcomes, response and interview timing, salary/location distributions, skill demand, self-declared skill profile and filtered CSV reports.                       |
| Interface              | Responsive layouts, light/dark themes, keyboard controls, accessible chart tables and isolated fictional demonstrations.                                                        |

### Application analytics

![CareerLens analytics on fictional application history](docs/screenshots/analytics.png)

### Job advertisement extraction

![CareerLens extraction review of a fictional advertisement](docs/screenshots/extraction.png)

### Email review

![CareerLens local review of fictional recruitment emails](docs/screenshots/email.png)

Screenshots show the actual production build running locally with fictional data.

## Technology

- React, strict TypeScript, Vite, Tailwind CSS, Lucide and Zustand
- Dexie and IndexedDB for storage, Zod for shared models and validation
- Papa Parse for CSV, Fuse.js for sample-dashboard search, Recharts for analytics
- Google Identity Services and MSAL Browser for optional mailbox authorisation
- Vitest, React Testing Library, fake-indexeddb, Playwright, ESLint and Prettier
- Manifest V3 browser extension built with Vite

## Architecture and local-first design

```mermaid
flowchart TD
    UI[React workspace and review screens] --> Domain[Domain services and Zod schemas]
    Domain --> Repo[Application repository]
    Repo --> DB[(IndexedDB via Dexie)]
    Domain --> Analysis[Local extraction, matching and analytics]
    CSV[CSV and JSON files] --> Domain
    Extension[Optional browser extension] -->|Validated JSON handoff| Domain
    Gmail[Optional Gmail API] -->|Read-only messages| Analysis
    Outlook[Optional Microsoft Graph] -->|Read-only messages| Analysis
    Analysis -->|Opt-in advertisement text| OpenRouter[Optional OpenRouter]
```

IndexedDB was selected for asynchronous, structured storage, indexes, versioned migrations and transactions. Dexie wraps the browser API and lets the application persist a status change and its timeline entry atomically. Personal and demo databases use separate CareerLens identifiers. Refreshing the browser preserves records in the same browser profile and origin. Clearing browser site data may remove them.

The repository interface separates storage from domain logic, and pure services calculate analytics, match emails and validate imports independently of React. Static HTML, JavaScript and CSS can run directly on GitHub Pages because persistence and business logic execute in the browser. Optional external services are contacted directly with user consent. There is no custom backend or hosted database.

Users control their records through editing, review, undo, deletion, export, and restoration. Application status suggestions require approval because recruitment text and matching can be ambiguous, delayed or misleading. Manual status controls support intentional changes and immediate undo. [Architecture details](docs/architecture.md)

## Job information extraction

Structured JobPosting metadata takes precedence, followed by conservative deterministic rules. Explicit salary, currency, period, sponsorship and experience information is preserved; unsupported values remain unknown. Advertised salary is independent of personal expected salary. The review form retains source evidence and marks corrections. Direct URL retrieval is limited by CORS, authentication, redirects and client-rendered websites. Paste the advertisement or use optional browser capture if retrieval fails. [Extraction methodology and fixture evaluation](docs/job-extraction.md)

### Optional OpenRouter

In the extraction dialog, provide your own key, choose a compatible free model (default `openrouter/free`), review the advertisement text and explicitly approve the request. The provider validates structured responses, checks free-model pricing and retains the key in memory for the dialog session. It receives no mailbox content. Live inference has not been tested with an authorised account. [Setup and limitations](docs/job-extraction.md#openrouter)

## Browser extension

```sh
npm ci
npm run build:extension
```

Open `chrome://extensions` or `edge://extensions`, enable Developer mode and load the unpacked `extension/dist/` directory. Open a job posting, click the extension and choose **Capture current job**. Review the preview, download or copy the capture JSON and import it into CareerLens through **Extract job advertisement**. Confirm the draft before saving. The extension uses `activeTab` and `scripting`, with no continuous monitoring or host-wide permission. File/clipboard handoff avoids sharing browser storage or placing advertisements in URLs.

The CI workflow produces a downloadable `careerlens-extension` artifact. Extract it and load the directory containing `manifest.json`. The extension is not published to a browser store. [Build configuration, transfer and compatibility](docs/browser-extension.md)

## Recruitment email classification

Rules recognise explicit acknowledgements, review, recruiter contact, assessments, interviews, offers and rejections. Job references and company/title evidence identify possible matching records. Classification runs locally to keep private messages in the browser and avoid external AI requests. Review suggestions before applying them, with additional confirmation for possible regressions or out-of-order messages. Only derived activity and permitted minimal message references are retained by default.

### Optional Gmail and Outlook

| Provider | Configuration                                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gmail    | Enable Gmail API, configure a Google OAuth web client and authorised JavaScript origin, add dedicated test users and request `gmail.readonly`. Public restricted-scope verification remains outstanding.     |
| Outlook  | Register a Microsoft Entra SPA, configure the exact `email-redirect.html` URI under your Pages subpath, and grant delegated `Mail.Read`. Personal account support depends on registration and tenant policy. |

Enter the public client ID at runtime in Email updates and explicitly authorise read-only access. No client secret is required. Fetch within a bounded date range and optional folder/label filters. Those filters reduce data retrieval but do not narrow the underlying mailbox-wide read-only permission. Synchronisation runs while the app is open; closed browsers cannot reliably execute synchronisation without a separate background service. Neither live mailbox OAuth flow has been verified with dedicated accounts. [Exact registration steps, consent and testing](docs/email-integration.md)

## CSV and JSON portability

Export all, selected or filtered records, exclude sensitive CSV fields, download a template or export history separately. Imports support delimiter/header detection, manual mapping, validated previews, date and salary normalisation and individual conflict decisions. Stable CSV columns and spreadsheet formula protection are documented. JSON backups retain supported records, histories, preferences and permitted message references, with validated merge or explicitly confirmed replacement. Credentials and raw mailbox contents are excluded. [Schema and restoration details](docs/data-portability.md)

## Analytics methodology

Metrics use unique application IDs and recorded status history, so a rejected application that reached interview still counts toward interview conversion. Outcome rates use submitted applications as denominator; automatic acknowledgements are separate from meaningful employer responses. Elapsed-time metrics use dated evidence and indicate the usable sample. Salary groups keep currencies and periods distinct and exclude unknown values from numeric calculations. Skill analysis normalises aliases, distinguishes required and desirable skills and compares them with a self-declared or unconfirmed CV-keyword profile. No competency or employability score is generated. [Metric definitions, denominators and filters](docs/analytics-methodology.md)

## Installation

Use Node 22.18.0 (see `.nvmrc`) and npm.

```sh
nvm install
npm ci
npm run dev
```

Open `http://localhost:5173/career-lens/`. Append `#demo` or `#demo-analytics` to explore fictional records.

## Testing and deployment

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run test:extension
```

Unit and integration tests use synthetic data, fake IndexedDB and mocked provider APIs. Playwright builds and serves only static files under the configured base path, with desktop and mobile flows, real browser IndexedDB and hash-route refreshes. The extension suite loads the built extension in Chromium. No email credentials or API keys are required.

```sh
PAGES_BASE=/portfolio-check/ npm run test:e2e
npm run build
```

The release checks on 23 December 2026 passed with Node 22.18.0: clean npm installation, lint, formatting, type checking, 76 unit/integration tests, 30 browser tests at `/career-lens/`, 30 at `/portfolio-check/`, and one unpacked Chromium extension test. Both site builds completed. The npm installation reported zero known vulnerabilities.

For GitHub Pages, choose **Settings → Pages → Build and deployment → GitHub Actions**. The [workflow](.github/workflows/verify.yml) installs from the lockfile, runs the checks and browser suites, uploads the extension artifact, and deploys the verified web build from `main`. It uses the configured Pages base path. For manual builds, set `PAGES_BASE=/your-repository/` or `/` for a root site. The web output is `dist/`; the static Outlook redirect and privacy page are included. Hash navigation works on a plain static host. Remote deployment is pending. [GitHub Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Privacy, limitations and future improvements

- All personal records are local to the browser profile and origin. Other scripts on the same origin share its browser trust boundary. Backups may contain sensitive user-entered text; store them securely.
- Imported content is treated as untrusted data. HTML is converted to inert text, schemas validate boundaries, and optional provider credentials are never bundled or exported. [Privacy policy](public/privacy.html)
- Local extraction and email classification are heuristic and require review. Complex MIME email, ambiguous wording, unsupported job sites and some metadata formats require manual handling.
- The extension is Chromium-tested. Actual Chrome toolbar capture and Edge-specific behaviour merit manual testing. Live Google/Microsoft authorisation, Gmail restricted-scope verification and OpenRouter inference remain unverified. No continuous closed-browser mailbox monitoring is provided.
- Future work includes live authorised provider smoke tests, broader extraction coverage, accessibility testing, and monitoring real release performance. See the [roadmap](ROADMAP.md) and [implementation review](docs/implementation-review.md).

## Licence

[MIT](LICENSE).
