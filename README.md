# CareerLens

**A local-first job search workspace for capturing vacancies, tracking applications and reviewing recruitment updates.**

CareerLens is a client-side productivity application for an everyday job search. Capture a vacancy, preserve its source, track application history, review suggested email updates and understand your progress. The core experience requires no account, API key, browser extension or backend.

The project is prepared for GitHub Pages. The expected repository-site address is `https://yoyo-yeung.github.io/career-lens/`. It returned HTTP 404 during release preparation, so a live deployment has not been verified. See the [deployment instructions](#deployment) below.

## Application screenshots

Screenshots show the actual production application running at a local GitHub Pages-style subpath, with explicitly fictional demonstration data.

![CareerLens dashboard with upcoming interviews, assessments, follow-ups and email suggestions](docs/screenshots/dashboard.png)

| Application tracker                                                           | Recruitment email review                                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| ![CareerLens searchable application table](docs/screenshots/applications.png) | ![CareerLens ambiguous email match awaiting review](docs/screenshots/email-review.png) |

![CareerLens historical application analytics and submission counts](docs/screenshots/analytics.png)

## Try the demo

Open CareerLens locally using the [installation instructions](#installation), then select **Load fictional workspace** on Dashboard. The demo adds fictional vacancies in Saved, Applied, Interview, Assessment, Offer and Rejected states, salary information, activity timelines and sample email suggestions. Previously saved application records are preserved. Loading again skips existing demo records.

1. Open **Applications → New application**. Enter a company and role, optionally mark it as fictional, and save.
2. For automatic local extraction, select **Paste description or HTML**, then paste an advertisement or choose a fictional example.
3. Select **Local** or **Disabled** summarisation, click **Extract and preview**, review the fields and save.
4. Open **Email updates**, choose a fictional example or paste a message and click **Analyse email**. Review matching evidence and confirm, edit or dismiss the proposed update. Ambiguous matches require a selection.
5. Open **Analytics** and enable **Include fictional examples** to explore the demonstration outcomes. Dashboard and Analytics share this setting during the current session.
6. In **Settings → Data management**, export CSV, import a CSV with column mapping and duplicate review, or download and restore a versioned JSON backup.

All these workflows run without external service credentials. The demo includes an application rejected after interview, interview invitations, recruitment rejections and ambiguous messages.

## Key features

| Area                     | Capabilities                                                                                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily productivity       | Actionable dashboard, due follow-ups, interview and assessment dates, saved filters, keyboard shortcuts and company/recruiter reuse                                   |
| Application tracking     | Searchable, sortable and paginated table, Kanban board, editable details, salary expectations, notes, tags, status history, duplicate warnings, bulk changes and undo |
| Job capture              | Manual entry, pasted text/inert HTML, structured JobPosting JSON-LD and optional Chromium extension transfer                                                          |
| Email review             | Deterministic classification, ranked candidate matches, explicit confirmation, chronology guards, pasted email and safe .eml import                                   |
| Analytics                | Submitted applications, historical response and conversion rates, salary distributions, employment breakdowns and confirmed skill matching                            |
| Data portability         | UTF-8 CSV import/export, blank template, activity export, JSON merge/replace restoration and backup reminders                                                         |
| Accessibility and layout | Responsive desktop/mobile interface, keyboard-accessible controls, light and dark themes                                                                              |

## Architecture

CareerLens uses React, TypeScript, Vite, Tailwind CSS, Dexie/IndexedDB, Zustand, Zod, Papa Parse, Fuse.js, Recharts and Lucide icons.

```mermaid
flowchart LR
    UI["React workspace"] --> Domain["TypeScript domain services"]
    Domain --> Validation["Zod validation"]
    Domain --> Repo["Repository interface"]
    Repo --> Dexie["Dexie / IndexedDB"]
    Domain --> Local["Local extraction, classification, analytics"]
    UI --> Export["CSV and JSON files"]
    Domain -. "Optional consented job advertisement" .-> AI["OpenRouter"]
```

The UI, business rules and persistence have independent responsibilities. Data and activity history remain in the browser, and multi-record writes are transactional. The deployable artifact consists of compiled static assets for GitHub Pages. No application server, hosted database or background cloud job is needed.

Read the [architecture](docs/architecture.md) and [implementation review](docs/implementation-review.md) for layer boundaries, schema migrations and earlier remediation work.

## Job capture and AI

```mermaid
flowchart LR
    Text["Pasted advertisement"] --> Local["Structured / rule-based extraction"]
    JSON["JobPosting JSON-LD"] --> Local
    Page["Open job tab"] --> Ext["Optional extension"]
    Ext --> Transfer["Clipboard / JSON file"]
    Transfer --> Local
    Local --> Review["Editable preview"]
    Local -. "Optional AI enhancement" .-> AI["OpenRouter"]
    AI --> Review
    Review --> Save["Explicit save"]
    Save --> DB["Local application and original description"]
```

A vacancy URL is a reference to the original page. Arbitrary job websites commonly deny cross-origin requests, so a static GitHub Pages application cannot reliably fetch their contents. Some advertisements also require a signed-in or rendered page. CareerLens accepts user-provided text and structured data directly, and the browser extension reads the current rendered tab when you request capture.

Extraction and summarisation are separately configurable:

| Extraction                          | Summary                   | Credentials                  |
| ----------------------------------- | ------------------------- | ---------------------------- |
| Structured metadata and local rules | Disabled                  | None                         |
| Structured metadata and local rules | Local extractive summary  | None                         |
| Optional OpenRouter assistance      | Disabled or local summary | User-provided OpenRouter key |
| Optional OpenRouter assistance      | AI-assisted summary       | User-provided OpenRouter key |

AI is opt-in. OpenRouter's free-model catalog and pricing are checked before AI requests, and local processing remains available if the provider fails. Generated summaries can be edited or removed. The original advertisement is preserved independently. The session key is kept in memory and never included in backups or the build.

See [job extraction and summarisation](docs/job-extraction.md).

## Optional browser extension

CareerLens Job Capture uses Manifest V3, `activeTab` and `scripting`. When you click its toolbar button, it reads relevant JobPosting metadata, visible vacancy text or your selected text from the current open tab. It presents a preview and transfers validated JSON via clipboard or a downloaded file. Capture requires an explicit action.

Build the unpacked extension:

```sh
npm ci
npm run build:extension
```

Open `chrome://extensions` or `edge://extensions`, enable Developer mode, choose **Load unpacked** and select `extension/dist/`.

On the CareerLens demo dashboard, find **CareerLens browser extension** and select **Download extension (ZIP)**. The download and Chrome/Edge installation instructions are also available in Settings and when choosing **Import extension capture** for a new application. Extract the archive before choosing **Load unpacked**.

The development and production build scripts automatically build and package the extension using the system `zip` command. The production archive is available at `dist/downloads/careerlens-job-capture.zip`. A successful CI run also provides a **careerlens-job-capture** artifact. No extension marketplace publication has been performed.

See [browser extension build and installation](docs/browser-extension.md).

## Recruitment email review

Paste an email, upload an `.eml` file or use a fictional sample. CareerLens classifies it locally, suggests candidate applications and shows supporting/conflicting evidence. Suggested status changes always require confirmation, because similar roles, quoted prior correspondence and out-of-order messages can be misleading. Fictional email reviews can only update fictional applications.

Gmail and Outlook connected-mailbox adapters were removed from this release. Direct mailbox access would require a Google Cloud OAuth web client or Microsoft Entra SPA registration, user consent, permitted origins/redirect URIs and provider-approved read-only mailbox scopes. Public Gmail access can require restricted-scope verification. Microsoft Graph delegated Mail.Read may require organisational consent. These configurations are unnecessary for the demo.

A browser-only application cannot guarantee ongoing mailbox monitoring after the user closes it. This release uses explicit local email imports, with no mailbox authorisation or foreground/background mailbox sync.

See [email classification](docs/email-classification.md) and [email integration status](docs/email-integration.md).

## Portability and analytics

Application records and preference data are persisted in the namespaced `careerlens-db` IndexedDB database. Reloading the same origin retains records. Clearing browser site storage or changing browsers can remove access to them. Regular JSON backups allow restoration or migration across browsers.

- CSV supports UTF-8, quoted and multiline values, column aliases and mappings, validation, duplicate review and spreadsheet formula escaping.
- JSON backups include application history, portable preferences and permitted review metadata. Merge protects existing records. Replace requires explicit confirmation. Backups and activity exports preserve supported relationships.

See [data portability and versioned formats](docs/data-portability.md).

Analytics count unique submitted applications and recorded historical milestones, including interviews followed by rejection. Rates show numerators, denominators and sample counts. Missing dates are excluded from response-time estimates when necessary. Salary values are grouped by exact currency and period. Saved skill requirements and confirmed personal skills produce transparent matching and missing-from-profile lists. Small cohorts are marked as limited evidence.

See [analytics methodology](docs/analytics-methodology.md).

## Installation

Use Node.js 20.19+, 22.13+ or a supported 24+ release, with npm and the system `zip` command (available on macOS and Linux, or via a compatible shell on Windows).

```sh
git clone https://github.com/yoyo-yeung/career-lens.git
cd career-lens
npm ci
npm run dev
```

Open the local URL printed by Vite. For the production version:

```sh
npm run build
npm run preview -- --base /career-lens/
```

Open the URL shown by the preview server under its `/career-lens/` subpath.

## Testing

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=2
npm run test:extension
npm run package:extension
```

Vitest uses fake IndexedDB for domain and repository integration tests. Playwright tests the production website at a repository-style subpath on desktop and mobile-sized Chromium. Extension browser tests use synthetic local pages and verify an actual unpacked Chromium extension. OpenRouter responses and selected browser APIs are mocked for integration tests; no real credential is needed.

To regenerate the documentation screenshots from the demo browser scenario:

```sh
CAREERLENS_SCREENSHOTS=1 npm run test:e2e -- tests/e2e/demo.spec.ts --project=chromium
```

The suite can also target an already-built static file server using the `CAREERLENS_TEST_URL` environment variable with its trailing slash, for example `http://127.0.0.1:4178/career-lens/`.

## Deployment

The [GitHub Actions workflow](.github/workflows/pages.yml) validates main-branch pushes, pull requests and manually dispatched builds. It installs locked dependencies with `npm ci`, runs lint, format checks, type checks, tests, production browser scenarios and extension tests, and creates the extension archive during the production build. Main-branch builds upload a Pages artifact and deploy it using GitHub's Pages actions. Pull requests only validate.

For an authorised release:

1. Make the repository public if intended and configure **Settings → Pages → Build and deployment → GitHub Actions**.
2. Push the reviewed commit to `main` or run the workflow manually on `main`.
3. Check the workflow's deployment output, open the published URL, and repeat a short credential-free demo smoke test.

Vite uses a relative base `./`, and in-memory workspace navigation means refresh returns to Dashboard while IndexedDB records persist. No server rewrite or backend process is required. The Pages deployment uses GitHub's own workflow permissions and requires no external API secrets.

## Release validation

Local release checks on 29 December 2026 used Node.js 20.19.2 and the locked dependencies installed via `npm ci`.

| Check                                         | Result                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Lint, formatting and strict TypeScript checks | Passed                                                                                                  |
| Unit and repository integration tests         | 77 passed                                                                                               |
| Production browser tests                      | 24 passed on desktop and mobile-sized Chromium, served by a plain static HTTP server at `/career-lens/` |
| Browser extension build and tests             | 7 passed, including actual unpacked Chromium extension capture                                          |
| Extension archive integrity                   | Passed ZIP verification; manifest and MIT licence at archive root                                       |
| Dependency audit                              | 0 reported vulnerabilities at validation time                                                           |

Production and extension builds completed. The installed Recharts 2 and ESLint 9 lines emit dependency deprecation notices; Zod emits non-fatal Rollup comment-annotation notices. Dependency maintenance remains on the roadmap.

| Area                                                 | Status                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Credential-free core application and demo            | Implemented and covered by production browser scenarios                                   |
| IndexedDB persistence, history and CSV/JSON recovery | Covered by unit, repository integration and browser tests                                 |
| Desktop and mobile                                   | Chromium desktop and mobile viewport emulation                                            |
| Optional OpenRouter                                  | Implemented; provider API behavior tested with mocks and local fallback                   |
| Browser extension                                    | Implemented; unpacked Chromium and synthetic capture fixtures tested                      |
| Gmail / Outlook                                      | Earlier connected adapters removed; local email import available                          |
| GitHub Pages                                         | Workflow configured; expected live URL returned HTTP 404, deployment pending verification |
| Extension marketplace                                | No publication performed                                                                  |

## Privacy, security and known limitations

- Data is stored in the browser. Repository paths on a shared GitHub Pages origin do not provide browser security isolation; database namespacing prevents accidental key collisions. Download backups and protect exported files.
- Imported source and email HTML are handled as inert text. Attachment contents, remote images and external links are not opened automatically. Recognizable structured URL credentials are removed before storage and export; avoid entering credentials or sensitive unrelated information into free-text fields.
- OpenRouter is optional and receives only explicitly consented job advertisement input. Availability of free models can change. Email text, confirmed personal skills and application analytics are processed locally.
- Rule-based extraction and email matching are heuristic. Review suggested fields, candidate matches and status decisions. The fictional evaluation fixtures are not representative of every real-world recruitment email.
- Extension capture depends on the accessible, rendered main-frame content. Unsupported layouts, inaccessible frames and protected browser pages may require manual copying.
- Styling and keyboard workflows are verified on Chromium desktop and mobile emulation. Physical mobile devices, broader browser coverage and assistive-technology testing remain future work.

See the [privacy policy](docs/privacy.md), [roadmap](ROADMAP.md) and [implementation review](docs/implementation-review.md).

## Licence

[MIT](LICENSE).
