# CareerLens Job Capture extension

The optional Manifest V3 extension is built from the same npm project as CareerLens. It works with Chrome and Chromium-based Edge. The web app can be used independently.

## Build and load locally

From the repository root, using the Node version in .nvmrc:

```sh
npm ci
npm run build:extension
```

The GitHub Actions verification workflow uploads a `careerlens-extension` artifact. Download and extract it, then load the folder containing `manifest.json`. CI builds on the pinned Node version and does not publish to extension stores.

The unpacked extension is in `extension/dist/`, which contains its own manifest and bundled assets. The web build remains `npm run build`, with output in `dist/`.

For Chrome, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the **extension/dist** folder. For Edge, use `edge://extensions` and follow the same loading steps. Pin CareerLens Job Capture from the browser's Extensions menu if desired. Rebuild and reload the extension after code changes. See the official [Chrome loading instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) and [Edge sideloading instructions](https://learn.microsoft.com/microsoft-edge/extensions-chromium/getting-started/extension-sideloading).

The **Open CareerLens** link targets `https://yoyo-yeung.github.io/career-lens/#capture` by default. For local development, set the destination when building:

```sh
CAREERLENS_APP_URL=http://localhost:5173/career-lens/ npm run build:extension
npm run dev
```

The configured destination accepts HTTPS or HTTP on localhost. It must be the app's exact path without credentials, query parameters or a fragment. The build adds the capture route fragment.

## Capture and transfer

1. Open an individual job advertisement. If automatic extraction fails, select just the advertisement text on the page first.
2. Open CareerLens Job Capture from the extensions menu and choose **Capture current job**. Review the detected fields and expand the captured description and metadata.
3. Choose **Download capture JSON** or **Copy capture JSON**. Only the previewed payload is transferred. Clipboard copying requires an explicit button click and can fail under browser clipboard policies; use the JSON file in that case.
4. Choose **Open CareerLens**. In the **Import browser extension capture** section, select the downloaded file or paste the copied JSON and choose **Preview capture**. You can also open this section from **Extract job advertisement** in any workspace.
5. Review and correct the application form, including missing information, then save. Duplicate checks and normal application validation run at that point. The destination workspace controls where the record is saved.

If the page is unsupported, use **Manual text capture** in the popup, or paste the description directly into the web app. Close the popup to discard its in-memory capture.

## Permissions and data handling

| Permission | Usage                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------- |
| activeTab  | Temporary access to the active tab after the user opens the extension action                 |
| scripting  | Execute the self-contained capture function in the top frame on pressing Capture current job |

The manifest contains no host permissions, background worker, persistent content scripts, browsing-history permission, tabs permission, storage permission, mailbox integration or remote executable code. The extension does not fetch job sites or call AI services. It reads the current DOM only after the capture button is pressed. See [Chrome activeTab documentation](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab).

The capture function prioritises JobPosting metadata and retains only recognised job fields. It selects a unique posting or a unique match to the current page URL. It avoids ambiguous multi-posting pages and uses user-selected text, marked job regions or a single semantic article/main region with job indicators as fallback. It does not capture entire page bodies. Forms, editable areas, hidden elements, navigation, dialogs and message regions are excluded. A selection intersecting hidden or unsupported content is refused. An explicit selection uses its own text so unrelated structured metadata cannot be mixed into it. Known account and messaging routes, non-HTTP(S) pages and the configured CareerLens application route are rejected. URL queries, fragments and embedded credentials are excluded from the transfer, which means some query-based vacancy links may require manual correction. Metadata descriptions are converted to inert plain text.

No extension storage is used. The transfer is a strict, versioned CareerLensCapture JSON document with source URL, page title, capture timestamp, capture method, visible text and optional allowlisted JobPosting metadata. Both ends validate the schema and size before processing. The web app reruns its shared local extractor on import. Neither transfer mode accesses IndexedDB across origins. Clipboard and file handoffs are user-mediated, so no cross-origin messaging listener, extension ID trust list or URL payload is needed. The app prompts for confirmation before saving, and the extension cannot access API keys or mailbox data. Review text before transferring because job advertisements themselves may contain personal or misleading information.

## Compatibility and testing

- Standards-based metadata works independently of a site's visual design. Dynamic pages are captured as rendered at the time of the button press; wait for the job to finish loading.
- Job boards with multiple vacancies, nonstandard markup, login requirements, embedded frames or restricted pages may require a manual selection or paste. No site-specific support is promised for LinkedIn, Indeed or other boards.
- The extension is built and tested using Chromium. Loading in Edge follows Microsoft's unpacked-extension workflow; the Edge binary is not required by CI.

```sh
npm test
npm run test:e2e
npm run test:extension
```

Unit tests use synthetic structured, unstructured, multi-posting, dynamic, unsupported and malicious HTML fixtures. Browser tests execute the capture function on synthetic HTML and exercise JSON upload, pasted transfer, invalid payload rejection and final save confirmation. The separate extension test loads the built extension in an isolated Chromium profile, checks its popup, manifest, clipboard write and file export, and executes the bundled capture function against a synthetic browser DOM using a simulated scripting call. Playwright does not exercise the actual toolbar gesture that grants activeTab. No tests scrape live third-party pages.
