import { createRoot } from "react-dom/client";
import { useState } from "react";
import {
  ScanSearch,
  Download,
  ClipboardCopy,
  ExternalLink,
} from "lucide-react";
import {
  captureSchema,
  serializeCapture,
  extractCapture,
  type JobCapture,
} from "../../src/domain/capture";
import { captureActivePosting } from "./page-capture";
import "./popup.css";
declare const __CAREERLENS_APP_URL__: string;
function Popup() {
  const [capture, setCapture] = useState<JobCapture>();
  const [manual, setManual] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const result = capture ? extractCapture(capture) : undefined;
  async function capturePage() {
    setBusy(true);
    setError("");
    setNotice("");
    setCapture(undefined);
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id === undefined || !tab.url || !/^https?:\/\//i.test(tab.url))
        throw new Error(
          "Open a supported job advertisement tab. Browser settings and extension pages cannot be captured.",
        );
      const expected = new URL(tab.url);
      const app = new URL(__CAREERLENS_APP_URL__);
      if (
        expected.origin === app.origin &&
        expected.pathname.replace(/\/$/, "") === app.pathname.replace(/\/$/, "")
      )
        throw new Error("Open a job advertisement tab outside CareerLens.");
      const [injected] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: captureActivePosting,
      });
      if (!injected?.result || "error" in injected.result)
        throw new Error(
          injected?.result?.error ??
            "Unable to access this page. Paste the job description manually.",
        );
      const captured = captureSchema.parse(injected.result.capture);
      expected.search = "";
      expected.hash = "";
      if (captured.url !== expected.href)
        throw new Error(
          "The active tab navigated during capture. Open the intended posting and retry.",
        );
      setCapture(captured);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Capture failed. Select or paste the advertisement text.",
      );
    } finally {
      setBusy(false);
    }
  }
  function manualCapture() {
    setError("");
    setNotice("");
    setCapture(undefined);
    try {
      const url = new URL(manualUrl);
      if (url.username || url.password)
        throw new Error("Remove embedded URL credentials.");
      url.search = "";
      url.hash = "";
      setCapture(
        captureSchema.parse({
          format: "CareerLensCapture",
          version: 1,
          capturedAt: new Date().toISOString(),
          method: "manual",
          url: url.href,
          title: "Manual job advertisement",
          text: manual,
        }),
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Enter a valid job URL and description.",
      );
    }
  }
  function download() {
    if (!capture) return;
    try {
      const url = URL.createObjectURL(
        new Blob([serializeCapture(capture)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "careerlens-capture.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Capture downloaded. Import the JSON file in CareerLens.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    }
  }
  async function copy() {
    if (!capture) return;
    try {
      await navigator.clipboard.writeText(serializeCapture(capture));
      setNotice(
        "Capture copied. Open CareerLens and paste it into the capture importer.",
      );
    } catch {
      setError("Clipboard access failed. Download the capture file instead.");
    }
  }
  return (
    <main>
      <header>
        <ScanSearch size={30} />
        <div>
          <h1>CareerLens</h1>
          <p>Job capture</p>
        </div>
      </header>
      <section>
        <p>
          Capture only the current job posting or the text you select on that
          page.
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={() => void capturePage()}
        >
          {busy ? "Capturing…" : "Capture current job"}
        </button>
        <details>
          <summary>Manual text capture</summary>
          <label>
            Job URL
            <input
              type="url"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="https://example.com/job"
            />
          </label>
          <label>
            Selected job description
            <textarea
              rows={5}
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Paste just the job advertisement"
            />
          </label>
          <button
            onClick={manualCapture}
            disabled={!manual.trim() || !manualUrl.trim() || busy}
          >
            Preview pasted text
          </button>
        </details>
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {capture && result && (
        <section className="preview">
          <div className="title">
            <h2>{result.fields.role ?? "Job title unknown"}</h2>
            <span>{capture.method}</span>
          </div>
          <p>{result.fields.company ?? "Company unknown"}</p>
          <small>{capture.title}</small>
          <small>{capture.url}</small>
          <dl>
            {Object.entries(result.fields)
              .filter(
                ([key]) =>
                  !["role", "company", "description", "url"].includes(key),
              )
              .map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>
                    {Array.isArray(value) ? value.join(", ") : String(value)}
                  </dd>
                </div>
              ))}
          </dl>
          {result.warnings.map((warning, i) => (
            <p className="error" key={i}>
              {warning}
            </p>
          ))}
          <details>
            <summary>Review captured description and metadata</summary>
            <pre>
              {capture.text ||
                result.fields.description ||
                "No description found"}
            </pre>
            {capture.metadata && (
              <pre>{JSON.stringify(capture.metadata, null, 2)}</pre>
            )}
          </details>
          <p>
            Review what will be transferred. You can correct and approve the
            application in CareerLens.
          </p>
          <button className="primary" onClick={download}>
            <Download size={17} />
            Download capture JSON
          </button>
          <button onClick={() => void copy()}>
            <ClipboardCopy size={17} />
            Copy capture JSON
          </button>
        </section>
      )}
      <a
        className="open"
        target="_blank"
        rel="noreferrer"
        href={__CAREERLENS_APP_URL__}
      >
        <ExternalLink size={16} />
        Open CareerLens
      </a>
      {notice && <p role="status">{notice}</p>}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Popup />);
