import { useCallback, useEffect, useRef, useState } from "react";
import { Mail, RefreshCw, X, ShieldCheck, ExternalLink } from "lucide-react";
import {
  approveSuggestion,
  alreadyMatched,
  messageKey,
  type EmailProvider,
  type EmailKind,
  type Suggestion,
  type EmailFolder,
} from "../../domain/email";
import type { Snapshot, Changes } from "../../domain/application";
import type { EmailPreferences } from "../../domain/portable-state";
import { GmailProvider, prepareGoogle } from "./gmail";
import { OutlookProvider, prepareOutlook, outlookRedirectUri } from "./outlook";
import { ManualEmailProvider, DemoEmailProvider } from "./manual";
import { EmailSyncEngine } from "./sync";

const defaults: EmailPreferences = {
  days: 30,
  intervalMinutes: 0,
  syncOnConnect: false,
};
type Props = {
  open: boolean;
  close: () => void;
  demo: boolean;
  data: Snapshot;
  commit: (plan: (current: Snapshot) => Changes) => Promise<void>;
};
const label = (kind: EmailKind) =>
  ({
    gmail: "Gmail",
    outlook: "Outlook",
    manual: "Manual import",
    demo: "Fictional demo",
  })[kind];
const safeError = (e: unknown) =>
  e instanceof Error ? e.message : "Mailbox operation failed.";
export function EmailPanel({ open, close, demo, data, commit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const engine = useRef(new EmailSyncEngine());
  const controller = useRef<AbortController | null>(null);
  const active = useRef<EmailProvider | undefined>(undefined);
  const latest = useRef(data);
  useEffect(() => {
    latest.current = data;
  }, [data]);
  const [kind, setKind] = useState<"manual" | "gmail" | "outlook" | "demo">(
    "manual",
  );
  const [clientId, setClientId] = useState("");
  const [consent, setConsent] = useState(false);
  const [provider, setProvider] = useState<EmailProvider>();
  const [connection, setConnection] = useState("disconnected");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [last, setLast] = useState<string>();
  const [prefs, setPrefs] = useState(
    data.portable?.emailPreferences ?? defaults,
  );
  const [folder, setFolder] = useState("");
  const [folders, setFolders] = useState<EmailFolder[]>([]);
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [subject, setSubject] = useState("");
  const [sender, setSender] = useState("");
  const [body, setBody] = useState("");
  const [detected, setDetected] = useState(0);
  const [removeKind, setRemoveKind] = useState<EmailKind>("gmail");
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(
    () => () => {
      controller.current?.abort();
      void active.current?.disconnect(false).catch(() => {});
    },
    [],
  );
  const perform = useCallback(
    async (
      label: string,
      operation: (signal: AbortSignal) => Promise<void>,
    ) => {
      if (controller.current) return;
      const abort = new AbortController();
      controller.current = abort;
      setBusy(label);
      setError("");
      setNotice("");
      try {
        await operation(abort.signal);
      } catch (e) {
        if (!abort.signal.aborted) setError(safeError(e));
        else setNotice("Operation cancelled.");
      } finally {
        if (controller.current === abort) {
          controller.current = null;
          setBusy("");
          setConnection(active.current?.status() ?? "disconnected");
        }
      }
    },
    [],
  );
  const syncProvider = useCallback(
    async (p: EmailProvider, signal: AbortSignal) => {
      const result = await engine.current.sync(
        p,
        latest.current,
        {
          days: prefs.days,
          folder:
            folder ||
            (p.kind === "gmail"
              ? "INBOX"
              : p.kind === "outlook"
                ? "inbox"
                : ""),
          search: p.kind === "manual" || p.kind === "demo" ? "" : search,
        },
        (candidate) => {
          setSuggestions((old) =>
            old.some(
              (s) => messageKey(s.message) === messageKey(candidate.message),
            )
              ? old
              : [...old, candidate],
          );
          setDetected((n) => n + 1);
        },
        signal,
      );
      setLast(result.lastSuccess);
      setNotice(result.found + " new suggested updates.");
    },
    [folder, prefs.days, search],
  );
  const syncNow = useCallback(() => {
    if (provider)
      void perform("Synchronising mailbox", (signal) =>
        syncProvider(provider, signal),
      );
  }, [provider, perform, syncProvider]);
  useEffect(() => {
    if (!provider || connection !== "connected" || !prefs.intervalMinutes)
      return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible" && !controller.current)
        syncNow();
    }, prefs.intervalMinutes * 60_000);
    return () => clearInterval(interval);
  }, [provider, connection, prefs.intervalMinutes, syncNow]);
  // No interactive login or network request on page load. Reopening a connected panel may sync if enabled.
  const wasOpen = useRef(false);
  useEffect(() => {
    const reopened = open && !wasOpen.current;
    wasOpen.current = open;
    if (
      reopened &&
      provider &&
      connection === "connected" &&
      prefs.syncOnConnect &&
      !controller.current
    )
      syncNow();
  }, [open, provider, connection, prefs.syncOnConnect, syncNow]);
  useEffect(() => {
    if (!provider) return;
    const timer = setInterval(() => setConnection(provider.status()), 15_000);
    return () => clearInterval(timer);
  }, [provider]);
  function prepare() {
    void perform("Preparing sign-in", async (signal) => {
      if (demo || !consent || !clientId.trim()) return;
      const p =
        kind === "gmail"
          ? new GmailProvider(clientId.trim(), await prepareGoogle())
          : new OutlookProvider(await prepareOutlook(clientId.trim()));
      if (signal.aborted) {
        await p.disconnect(false);
        return;
      }
      active.current = p;
      setProvider(p);
      setNotice("Ready. Choose Connect to authorise read-only mailbox access.");
    });
  }
  function connect() {
    if (!provider || !consent) return;
    void perform("Authorising mailbox", async (signal) => {
      setConnection("connecting");
      await provider.connect(signal);
      signal.throwIfAborted();
      setConnection(provider.status());
      if (prefs.syncOnConnect) await syncProvider(provider, signal);
      else
        setNotice(
          "Mailbox connected. Choose Sync now to fetch relevant messages.",
        );
    });
  }
  function disconnect() {
    if (!provider) return;
    void perform("Disconnecting", async () => {
      try {
        await provider.disconnect(true);
      } finally {
        active.current = undefined;
        setProvider(undefined);
        setConnection("disconnected");
        setFolders([]);
        setLast(undefined);
        setSuggestions((old) =>
          old.filter((s) => s.message.provider !== provider.kind),
        );
        engine.current.clear();
        setDetected(0);
        setSelected({});
        setConsent(false);
      }
    });
  }
  function importManual() {
    void perform("Processing local message", async (signal) => {
      const p = new ManualEmailProvider();
      await p.connect();
      await p.add({ subject, sender, body });
      await syncProvider(p, signal);
      await p.disconnect();
      setSubject("");
      setSender("");
      setBody("");
    });
  }
  function demoSync() {
    void perform("Processing fictional emails", async (signal) => {
      const p = new DemoEmailProvider();
      await p.connect();
      await syncProvider(p, signal);
      await p.disconnect();
    });
  }
  async function approve(candidate: Suggestion, applicationId: string) {
    const job = data.jobs.find((j) => j.id === applicationId);
    if (!job) return;
    void perform("Saving approved update", async () => {
      await commit((current) => approveSuggestion(current, candidate, job));
      setSuggestions((old) =>
        old.filter(
          (s) => messageKey(s.message) !== messageKey(candidate.message),
        ),
      );
      setNotice("Application updated.");
    });
  }
  function removeLocal() {
    if (
      !window.confirm(
        "Remove saved " +
          label(removeKind) +
          " message references and pending suggestions? Approved application changes remain.",
      )
    )
      return;
    void perform("Removing local references", async () => {
      await commit((current) => ({
        portable: {
          ...current.portable,
          emailMatches: (current.portable?.emailMatches ?? []).filter(
            (m) => m.provider !== removeKind,
          ),
        },
      }));
      setSuggestions((old) =>
        old.filter((s) => s.message.provider !== removeKind),
      );
      engine.current.clear();
      if (removeKind === "manual") {
        setSender("");
        setSubject("");
        setBody("");
      }
      setDetected(0);
      setLast(undefined);
      setNotice(
        "Saved message references and pending suggestions removed. Approved application changes remain in the timeline.",
      );
    });
  }
  const pending = suggestions.filter((s) => !alreadyMatched(data, s.message));
  const live = kind === "gmail" || kind === "outlook";
  return (
    <dialog
      ref={dialog}
      className="email-dialog"
      aria-label="Email integrations"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="panelhead">
        <div>
          <h2>
            <Mail size={21} />
            Email updates
          </h2>
          <small>
            {demo
              ? "Fictional workspace"
              : "Optional mailbox access · Local processing"}
          </small>
        </div>
        <button aria-label="Close email settings" onClick={close}>
          <X />
        </button>
      </div>
      <div className="email-body">
        <div className="notice">
          <ShieldCheck size={17} />
          No email changes or external AI processing. Only approved updates and
          minimal message references are saved.
        </div>
        <label>
          Email provider
          <select
            value={kind}
            disabled={!!provider || !!busy}
            onChange={(e) => {
              setKind(e.target.value as typeof kind);
              setConsent(false);
              setClientId("");
              setError("");
              setNotice("");
              setFolder("");
              setSearch(
                e.target.value === "gmail"
                  ? "{application interview offer recruiter}"
                  : "application",
              );
            }}
          >
            <option value="manual">Manual email import</option>
            {demo ? (
              <option value="demo">Fictional demo emails</option>
            ) : (
              <>
                <option value="gmail">Gmail</option>
                <option value="outlook">Outlook</option>
              </>
            )}
          </select>
        </label>
        {kind === "manual" && (
          <section className="email-card">
            <h3>Paste an email</h3>
            <label>
              Sender (optional)
              <input
                value={sender}
                onChange={(e) => setSender(e.target.value)}
              />
            </label>
            <label>
              Subject
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label>
              Message text
              <textarea
                rows={6}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Paste the recruitment email text"
              />
            </label>
            <label>
              Import text email file
              <input
                type="file"
                accept=".txt,.eml,text/plain,message/rfc822"
                disabled={!!busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file)
                    void perform("Reading local file", async () => {
                      if (file.size > 500_000)
                        throw new Error(
                          "Email file is too large. Paste the relevant plain text.",
                        );
                      const text = await file.text();
                      const parts = text.split(/\r?\n\r?\n/);
                      if (/^(?:From|Subject|Date|To):/im.test(parts[0] ?? "")) {
                        setSender(
                          parts[0]?.match(/^From:\s*(.*)$/im)?.[1] ?? "",
                        );
                        setSubject(
                          parts[0]?.match(/^Subject:\s*(.*)$/im)?.[1] ?? "",
                        );
                        setBody(parts.slice(1).join("\n\n"));
                      } else setBody(text);
                    });
                }}
              />
            </label>
            <button
              className="primary"
              disabled={!!busy || (!subject.trim() && !body.trim())}
              onClick={importManual}
            >
              Analyse email locally
            </button>
          </section>
        )}
        {kind === "demo" && (
          <section className="email-card">
            <h3>Demo messages</h3>
            <p>
              Generate fictional recruitment messages for the sample
              applications.
            </p>
            <button className="primary" disabled={!!busy} onClick={demoSync}>
              Load demo emails
            </button>
          </section>
        )}
        {live && (
          <section className="email-card">
            <h3>{label(kind)} connection</h3>
            <p>
              {kind === "gmail"
                ? "Google OAuth client ID from your own configured test project. Public Gmail approval has not been established."
                : "Microsoft Entra application (client) ID registered as a single-page application."}
            </p>
            <label>
              Public OAuth client ID
              <input
                autoComplete="off"
                value={clientId}
                disabled={!!provider || !!busy}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={
                  kind === "gmail"
                    ? "…apps.googleusercontent.com"
                    : "Application client ID"
                }
              />
            </label>
            {kind === "gmail" ? (
              <small>Authorised JavaScript origin: {location.origin}</small>
            ) : (
              <small>SPA redirect URI: {outlookRedirectUri()}</small>
            )}
            <label className="email-check">
              <input
                type="checkbox"
                checked={consent}
                disabled={connection === "connected" || !!busy}
                onChange={(e) => setConsent(e.target.checked)}
              />
              I authorise read-only mailbox access for local recruitment update
              detection. Filters limit retrieval, not the OAuth permission.
            </label>
            <div className="email-actions">
              {!provider ? (
                <button
                  className="primary"
                  disabled={!!busy || !consent || !clientId.trim()}
                  onClick={prepare}
                >
                  Prepare sign-in
                </button>
              ) : (
                <>
                  <button
                    className="primary"
                    disabled={!!busy || !consent || connection === "connected"}
                    onClick={connect}
                  >
                    {connection === "expired" ? "Reauthorise" : "Connect"}
                  </button>
                  <button
                    disabled={!!busy || connection !== "connected"}
                    onClick={syncNow}
                  >
                    <RefreshCw size={16} />
                    Sync now
                  </button>
                  <button disabled={!!busy} onClick={disconnect}>
                    Disconnect
                  </button>
                </>
              )}
            </div>
            <p>
              Status: <strong className="email-value">{connection}</strong>
            </p>
            {connection === "expired" && (
              <p role="alert">
                Authorisation expired. Choose Reauthorise to resume.
              </p>
            )}
            {kind === "gmail" ? (
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noreferrer"
              >
                Manage Google permissions <ExternalLink size={14} />
              </a>
            ) : (
              <>
                <a
                  href="https://myapps.microsoft.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Manage work/school Microsoft consent{" "}
                  <ExternalLink size={14} />
                </a>
                <a
                  href="https://account.live.com/consent/Manage"
                  target="_blank"
                  rel="noreferrer"
                >
                  Manage personal Microsoft consent <ExternalLink size={14} />
                </a>
              </>
            )}
            <p>
              Last successful sync:{" "}
              {last ? new Date(last).toLocaleString() : "None this session"}
            </p>
            <h3>Synchronisation preferences</h3>
            <div className="email-options">
              <label>
                Lookback days
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={prefs.days}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      days: Math.max(
                        1,
                        Math.min(90, Number(e.target.value) || 1),
                      ),
                    }))
                  }
                />
              </label>
              <label>
                Refresh while app is active
                <select
                  value={prefs.intervalMinutes}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      intervalMinutes: Number(
                        e.target.value,
                      ) as EmailPreferences["intervalMinutes"],
                    }))
                  }
                >
                  <option value={0}>Manual only</option>
                  <option value={5}>Every 5 minutes</option>
                  <option value={15}>Every 15 minutes</option>
                  <option value={30}>Every 30 minutes</option>
                </select>
              </label>
            </div>
            <label className="email-check">
              <input
                type="checkbox"
                checked={prefs.syncOnConnect}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, syncOnConnect: e.target.checked }))
                }
              />
              Sync when opening email settings or reconnecting
            </label>
            <button
              disabled={!!busy}
              onClick={() =>
                void perform("Saving preferences", async () => {
                  await commit((current) => ({
                    portable: {
                      ...current.portable,
                      emailMatches: current.portable?.emailMatches ?? [],
                      emailPreferences: prefs,
                    },
                  }));
                  setNotice("Preferences saved.");
                })
              }
            >
              Save preferences
            </button>
            <label>
              {kind === "gmail" ? "Gmail label ID" : "Outlook folder ID"}
              <input
                value={folder}
                disabled={!!busy}
                placeholder={kind === "gmail" ? "INBOX" : "inbox"}
                onChange={(e) => setFolder(e.target.value)}
              />
            </label>
            <button
              disabled={!!busy || connection !== "connected" || !provider}
              onClick={() =>
                provider &&
                void perform("Loading folders", async (signal) =>
                  setFolders(await provider.folders(signal)),
                )
              }
            >
              Load labels / folders
            </button>
            {!!folders.length && (
              <label>
                Choose label or folder
                <select
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                >
                  <option value="">Inbox (default)</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {kind === "gmail"
                ? "Gmail search query"
                : "Outlook subject contains"}
              <input
                value={search}
                disabled={!!busy}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <p>
              Sync is active only while this workspace is open and authorised. A
              reload requires reconnection. No background monitoring runs when
              the app is closed.
            </p>
          </section>
        )}
        {busy && (
          <div role="status">
            {busy}…{" "}
            <button onClick={() => controller.current?.abort()}>Cancel</button>
          </div>
        )}
        {error && (
          <div role="alert">
            {error}
            {error.includes("rate limit") && (
              <p>Wait before retrying; the provider cursor has not advanced.</p>
            )}
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        <section className="email-card">
          <h3>
            Suggested updates <span>{pending.length}</span>
          </h3>
          <p>
            {detected} detected this session. Review current status and evidence
            before approval.
          </p>
          {!pending.length && <p>No pending recruitment updates.</p>}
          {pending.map((candidate) => {
            const key = messageKey(candidate.message);
            const target =
              selected[key] ??
              (candidate.applicationIds.length === 1
                ? candidate.applicationIds[0]
                : "") ??
              "";
            const job = data.jobs.find((j) => j.id === target);
            return (
              <article className="email-suggestion" key={key}>
                <b>{candidate.message.subject || "(No subject)"}</b>
                <small>
                  {label(candidate.message.provider)} ·{" "}
                  {new Date(candidate.message.receivedAt).toLocaleString()} ·{" "}
                  {candidate.message.sender}
                </small>
                <p>
                  Suggested status: <b>{candidate.classification.status}</b>
                </p>
                <p>Evidence: “{candidate.classification.evidence}”</p>
                {candidate.message.link && (
                  <a
                    href={candidate.message.link}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open original message <ExternalLink size={14} />
                  </a>
                )}
                <label>
                  Choose application
                  <select
                    value={target}
                    onChange={(e) =>
                      setSelected((old) => ({ ...old, [key]: e.target.value }))
                    }
                  >
                    <option value="">Select manually</option>
                    {data.jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.company} — {j.role} ({j.status})
                        {candidate.applicationIds.includes(j.id)
                          ? " · Possible match"
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>
                {candidate.applicationIds.length !== 1 && (
                  <p>Match is uncertain. Choose the correct application.</p>
                )}
                {job && (
                  <p>
                    {job.status} → {candidate.classification.status}
                  </p>
                )}
                <div className="email-actions">
                  <button
                    className="primary"
                    disabled={!!busy || !job}
                    onClick={() => void approve(candidate, target)}
                  >
                    Approve update
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      setSuggestions((old) =>
                        old.filter((s) => messageKey(s.message) !== key),
                      )
                    }
                  >
                    Dismiss
                  </button>
                </div>
              </article>
            );
          })}
        </section>
        <section className="email-card">
          <h3>Remove local email data</h3>
          <p>
            Remove saved message references and pending suggestions for a
            provider. Approved changes stay in application history.
          </p>
          <label>
            Provider
            <select
              value={removeKind}
              onChange={(e) => setRemoveKind(e.target.value as EmailKind)}
            >
              {(["gmail", "outlook", "manual", "demo"] as const).map((k) => (
                <option key={k} value={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          </label>
          <button className="danger" disabled={!!busy} onClick={removeLocal}>
            Remove saved references
          </button>
        </section>
        <a
          href={import.meta.env.BASE_URL + "privacy.html"}
          target="_blank"
          rel="noreferrer"
        >
          Privacy policy <ExternalLink size={14} />
        </a>
      </div>
    </dialog>
  );
}
