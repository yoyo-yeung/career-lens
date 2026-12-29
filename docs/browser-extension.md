# CareerLens browser extension

CareerLens Job Capture is an optional Manifest V3 extension for Chromium-based Chrome and Microsoft Edge. It captures a single vacancy from the tab the user has opened, then presents a preview and transfers a versioned JSON payload to the existing CareerLens import workflow. All processing is local.

## Build

Use the existing repository dependencies and Node.js version requirements.

```sh
npm ci
npm run build:extension
```

The unpacked extension is generated in `extension/dist/`. That directory contains `manifest.json`, the popup HTML and its bundled static assets. Build it again after editing source files. The website still builds separately with `npm run build` and can be served at a GitHub Pages repository subpath.

## Download and package

On the CareerLens dashboard, select **Download extension (ZIP)** under **CareerLens browser extension** and expand the installation and usage instructions. The same download is available in Settings and when choosing **Import extension capture** for a new application. The GitHub Actions workflow builds and tests the extension, uploads a **careerlens-job-capture** artifact, and includes the ZIP archive in the deployed site's `downloads/careerlens-job-capture.zip` path. The live Pages deployment is pending verification.

The development and production build commands automatically generate the archive with the system `zip` utility (available on macOS and commonly installed on Linux). For a production archive, run:

```sh
npm run build
```

The packaging script creates `public/downloads/careerlens-job-capture.zip`, with `manifest.json` at the archive root. Vite serves it in development and copies it into `dist/downloads/` for production. Extract the archive into a directory before choosing **Load unpacked**. To regenerate only the archive, run `npm run build:extension` followed by `npm run package:extension`. The unpacked build itself needs only Node/npm and works without the ZIP utility.

## Install an unpacked extension

Chrome

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Choose **Load unpacked** and select the extracted folder containing `manifest.json` (or the repository's `extension/dist` directory).
4. Pin CareerLens Job Capture in the browser's extensions menu if desired.

Microsoft Edge

1. Open `edge://extensions`.
2. Enable Developer mode.
3. Choose **Load unpacked** and select the extracted folder containing `manifest.json` (or `extension/dist`).
4. Make CareerLens Job Capture available in the toolbar.

After rebuilding, use Reload on the installed extension's management card. Installation is local and requires no extension-store publication.

## Capture and transfer

1. Open the vacancy itself in Chrome or Edge and wait for its description to render.
2. Click CareerLens Job Capture in the toolbar. The extension reads the current tab's URL, page title and relevant content once.
3. Review the suggested job fields and description. Structured JobPosting fields are preferred when present. When the page has a much fuller visible article than its metadata teaser, the full visible description is selected automatically. Choose a different description source (visible job content or selected text) when needed. If more than one structured vacancy is detected, choose one before transferring.
4. For unsupported layouts, select only the job description text on the page, then reopen the extension. Click Refresh capture in the popup to read the current rendered state again.
5. Click **Copy capture JSON**. Open your CareerLens website, go to **Applications → New application → Import extension capture**, and click **Paste from clipboard** or paste directly into the JSON field.
6. Click **Extract and preview**, correct the suggested values if necessary and explicitly click **Save application**.

If clipboard access is unavailable, use **View structured JSON** and copy the selected text manually, or click **Download JSON**. In CareerLens's extension import workflow, use **Choose JSON file** and select that file. The same validation and review apply.

The extension never opens, fetches or navigates to the vacancy URL. It cannot access the CareerLens IndexedDB database or its in-memory AI credentials. Clipboard and file transfer work with any local or GitHub Pages installation of CareerLens. A direct messaging bridge is intentionally unnecessary for this workflow, and no description is encoded in URL parameters.

## Permissions and data handling

| Permission  | Purpose                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| `activeTab` | Temporary access to the tab selected when the user clicks the extension action. |
| `scripting` | Execute one capture function in the selected tab's isolated main-frame context. |

The popup calls the browser Clipboard API directly after the user presses Copy. JSON export uses a local Blob download. No clipboard-read, downloads, storage, tabs, host-wide browsing, background worker or externally connectable permission is required.

The extension reads only JobPosting data from JSON-LD and relevant text from visible job containers or explicitly selected text. Metadata is projected onto known job fields and validated again at the popup boundary. Structured fields, visible text, and the application import reuse CareerLens's existing domain schemas and local extraction service.

Capture excludes hidden elements, scripts, forms and their values, embedded frames, navigation, unrelated sidebar and account regions. It ignores unrelated metadata properties and strips URL credentials, fragments and unrelated query parameters. A small allowlist of vacancy-reference query keys can be retained. Obvious credential-like values and email addresses are omitted, with warnings in the preview. Identifiable account, authentication and mailbox pages or content are rejected. The underlying page is left unchanged.

The extension does not access cookies, browser history, local storage, authentication state or the main application's API credentials. No network requests are made by its popup. Navigation or background activity does not trigger capture. Captured information stays in popup memory until the user copies or downloads it, and the application saves it only after review.

## Compatibility and limitations

- Standards-based JobPosting JSON-LD, common job-specific containers, and unambiguous visible-text job regions including editorial career articles are supported. The extension does not promise support for every site.
- Restricted browser pages, extension-store pages and inaccessible frames cannot be captured. The extension does not bypass sign-in, paywalls, access controls or website protections.
- Only the current main frame and current rendered DOM are considered. Closed shadow roots, cross-origin embedded content, and text that has not yet rendered may need manual copying. Refresh after content loads.
- A listing with multiple structured postings requires an individual choice. A listing with several visible job regions requires a selection or structured metadata. The extension does not automatically bulk-capture vacancies.
- The extension avoids broad full-page text collection. On unsupported layouts, select the relevant vacancy text. Very large text or metadata blocks are bounded and may be omitted or truncated with a warning.
- The sanitization rules remove common sensitive patterns and irrelevant regions, but cannot classify every possible free-text value. Review the preview and choose only the job advertisement itself; do not copy unrelated personal content.
- The captured description is the visible or structured text after privacy filtering. The application preserves that captured text independently of generated summaries.
- Local automated tests exercise the actual unpacked extension and toolbar active-tab grant in bundled Chromium. Separate popup transfer tests use a mocked browser API. Chrome and Edge installation use the same static extension build.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:extension
```

Unit tests validate the shared transfer schema, structured extraction, single-vacancy selection and malformed payload rejection. Browser tests use local synthetic pages for structured, missing, malformed and multiple metadata, dynamic rendering, selected text, unsupported layouts, and untrusted content. They verify privacy filtering, popup copy/download, application import review and the actual unpacked extension toolbar capture. The GitHub Pages workflow runs the extension suite with local fixtures before deploying the website. No live job website or API key is required.

Official browser references:

- [Chrome activeTab and scripting](https://developer.chrome.com/docs/extensions/get-started/tutorial/scripts-activetab)
- [Chrome scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting)
- [Microsoft Edge unpacked installation](https://learn.microsoft.com/microsoft-edge/extensions/getting-started/extension-sideloading)
- [Playwright Chromium extension testing](https://playwright.dev/docs/chrome-extensions)
