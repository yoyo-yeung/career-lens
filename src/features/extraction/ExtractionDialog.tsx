import { useEffect, useRef, useState } from "react";
import { X, FileText, Link, WandSparkles } from "lucide-react";
import {
  JobExtractionService,
  retrieveAdvertisement,
  type ExtractionResult,
} from "../../domain/job-extraction";
import { OpenRouterExtractionProvider, DEFAULT_MODEL } from "./openrouter";
import { parseCapture, extractCapture } from "../../domain/capture";
import { exampleAdvertisement } from "./examples";
const service = new JobExtractionService();
type Props = {
  demo: boolean;
  close: () => void;
  review: (result: ExtractionResult) => void;
};
export function ExtractionDialog({ demo, close, review }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [captureText, setCaptureText] = useState("");
  const [captureImported, setCaptureImported] = useState(false);
  const [text, setText] = useState("");
  const [metadata, setMetadata] = useState("");
  const [url, setUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [models, setModels] = useState([
    { id: DEFAULT_MODEL, name: "Free models router" },
  ]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<ExtractionResult>();
  const [consent, setConsent] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => () => controller.current?.abort(), []);
  function invalidate() {
    setCaptureImported(false);
    setResult(undefined);
    setConsent(false);
    setError("");
  }
  function importCapture(content: string) {
    setError("");
    const capture = parseCapture(content);
    const next = extractCapture(capture);
    setText(next.text);
    setUrl(capture.url);
    setMetadata(
      capture.metadata ? JSON.stringify(capture.metadata, null, 2) : "",
    );
    setResult(next);
    setConsent(false);
    setCaptureImported(true);
    setCaptureText("");
  }
  function runLocal() {
    try {
      setError("");
      setResult(service.extract({ text, url, metadata }));
      setConsent(false);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to extract this advertisement.",
      );
    }
  }
  async function perform(
    label: string,
    operation: (signal: AbortSignal) => Promise<void>,
  ) {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(label);
    setError("");
    try {
      await operation(abort.signal);
    } catch (e) {
      if (!abort.signal.aborted)
        setError(
          e instanceof Error && e.name === "TimeoutError"
            ? "Request timed out. Try again or continue with local extraction."
            : e instanceof Error
              ? e.message
              : "Request failed.",
        );
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setBusy("");
      }
    }
  }
  function fetchUrl() {
    void perform("Retrieving advertisement", async (signal) => {
      const body = await retrieveAdvertisement(url, signal);
      if (signal.aborted) return;
      setText(body);
      setMetadata("");
      setConsent(false);
      setResult(service.extract({ text: body, url }));
    });
  }
  function loadModels() {
    void perform("Checking current free models", async (signal) => {
      const choices = await new OpenRouterExtractionProvider("", model).models(
        signal,
      );
      if (signal.aborted) return;
      if (!choices.length)
        throw new Error("No compatible free models are currently listed.");
      setModels(choices);
      if (!choices.some((m) => m.id === model)) setModel(choices[0]!.id);
    });
  }
  function enhance() {
    if (!result || !consent) return;
    void perform("Extracting with OpenRouter", async (signal) => {
      const next = await service.enhance(
        result,
        new OpenRouterExtractionProvider(apiKey, model),
        signal,
      );
      if (!signal.aborted) {
        setResult(next);
        setConsent(false);
      }
    });
  }
  return (
    <dialog
      ref={ref}
      className="extraction-dialog"
      aria-label="Extract job advertisement"
      onCancel={(e) => {
        e.preventDefault();
        controller.current?.abort();
        close();
      }}
    >
      <div className="panelhead">
        <div>
          <h2>Extract job advertisement</h2>
          <small>
            {demo
              ? "Demo workspace · Fictional examples"
              : "Review fields before saving"}
          </small>
        </div>
        <button
          aria-label="Close extraction"
          onClick={() => {
            controller.current?.abort();
            close();
          }}
        >
          <X />
        </button>
      </div>
      <div className="extract-body">
        <details open={window.location.hash === "#capture" || undefined}>
          <summary>Import browser extension capture</summary>
          <p>
            Choose a capture JSON file or paste the copied capture. Review and
            approve before saving.
          </p>
          <label>
            Capture JSON file
            <input
              type="file"
              accept=".json,application/json"
              disabled={!!busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file)
                  void perform("Reading capture", async (signal) => {
                    if (file.size > 2_000_000)
                      throw new Error("Capture file is too large.");
                    const content = await file.text();
                    if (!signal.aborted) importCapture(content);
                  });
                e.target.value = "";
              }}
            />
          </label>
          <label>
            Paste capture JSON
            <textarea
              rows={4}
              value={captureText}
              disabled={!!busy}
              onChange={(e) => setCaptureText(e.target.value)}
              placeholder="Paste JSON copied from CareerLens Job Capture"
            />
          </label>
          <button
            disabled={!!busy || !captureText.trim()}
            onClick={() => {
              try {
                importCapture(captureText);
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "Invalid capture file.",
                );
              }
            }}
          >
            Preview capture
          </button>
          {captureImported && (
            <p role="status">
              Capture imported. Review the application form before saving.
            </p>
          )}
        </details>
        <label>
          Job URL (optional)
          <div className="url-row">
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                invalidate();
              }}
              disabled={!!busy}
              placeholder="https://company.example/jobs/123"
            />
            <button disabled={!!busy || !url.trim()} onClick={fetchUrl}>
              <Link size={16} />
              Retrieve URL
            </button>
          </div>
        </label>
        <p>
          Retrieval uses the browser directly. If the site blocks access, paste
          the description or metadata below.
        </p>
        <label>
          Job description
          <textarea
            rows={9}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              invalidate();
            }}
            disabled={!!busy}
            placeholder="Paste the job advertisement text or HTML…"
          />
        </label>
        <div className="extract-actions">
          <button
            disabled={!!busy}
            onClick={() => {
              setText(exampleAdvertisement);
              setUrl("");
              setMetadata("");
              invalidate();
            }}
          >
            <FileText size={16} />
            Use fictional example
          </button>
          <label>
            Import advertisement file
            <input
              type="file"
              accept=".txt,.json,.jsonld,.html,.htm,text/plain,application/json,text/html"
              disabled={!!busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file)
                  void perform("Reading file", async (signal) => {
                    if (file.size > 2_000_000)
                      throw new Error(
                        "File exceeds 2 MB. Paste the relevant excerpt.",
                      );
                    const content = await file.text();
                    if (!signal.aborted) {
                      let candidate: unknown;
                      try {
                        candidate = JSON.parse(content.replace(/^\uFEFF/, ""));
                      } catch {
                        /* ordinary ad text */
                      }
                      if (
                        candidate &&
                        typeof candidate === "object" &&
                        "format" in candidate &&
                        candidate.format === "CareerLensCapture"
                      )
                        importCapture(content);
                      else {
                        setText(content);
                        setMetadata("");
                        invalidate();
                      }
                    }
                  });
              }}
            />
          </label>
        </div>
        <details>
          <summary>JobPosting JSON-LD metadata (optional)</summary>
          <label>
            Structured metadata
            <textarea
              rows={6}
              value={metadata}
              disabled={!!busy}
              onChange={(e) => {
                setMetadata(e.target.value);
                invalidate();
              }}
              placeholder='{"@type":"JobPosting","title":"…"}'
            />
          </label>
        </details>
        <button
          className="primary"
          disabled={!!busy || (!text.trim() && !metadata.trim())}
          onClick={runLocal}
        >
          <WandSparkles size={18} />
          Extract locally
        </button>
        {result && (
          <section aria-label="Extraction summary" className="extract-summary">
            <h3>Extraction preview</h3>
            <p>
              {Object.keys(result.fields).length} fields found. Missing values
              remain blank.
            </p>
            {result.warnings.map((w, i) => (
              <p role="alert" key={i}>
                {w}
              </p>
            ))}
            <dl>
              {Object.entries(result.fields)
                .filter(([field]) => field !== "description")
                .map(([field, value]) => (
                  <div key={field}>
                    <dt>{field}</dt>
                    <dd>
                      {Array.isArray(value) ? value.join(", ") : String(value)}
                    </dd>
                  </div>
                ))}
            </dl>
            <details>
              <summary>Optional OpenRouter assistance</summary>
              <p>
                Only the advertisement text is sent to OpenRouter. Your key is
                held in memory while this dialog is open. Free model
                availability varies.
              </p>
              <label>
                OpenRouter API key
                <input
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  disabled={!!busy}
                />
              </label>
              <label>
                Free model
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  disabled={!!busy}
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.id})
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={!!busy} onClick={loadModels}>
                Refresh compatible free models
              </button>
              <details>
                <summary>Text to send for AI extraction</summary>
                <pre className="payload">{result.text}</pre>
              </details>
              <label className="consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={!!busy}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I approve sending this advertisement text to OpenRouter. It
                contains no mailbox contents or credentials.
              </label>
              <button
                disabled={!!busy || !apiKey.trim() || !consent || !result.text}
                onClick={enhance}
              >
                Fill missing fields with AI
              </button>
            </details>
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => review(result)}
            >
              Review application form
            </button>
          </section>
        )}
        {busy && (
          <div role="status">
            {busy}…{" "}
            <button onClick={() => controller.current?.abort()}>
              Cancel request
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
