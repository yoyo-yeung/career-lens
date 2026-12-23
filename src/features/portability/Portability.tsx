import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import type {
  Snapshot,
  JobApplication,
  Changes,
} from "../../domain/application";
import type { PortableState } from "../../domain/portable-state";
import {
  exportCsv,
  exportActivities,
  fields,
  sensitive,
  parseCsv,
  previewCsv,
  evaluateImport,
  planImport,
  type Parsed,
  type Mapping,
  type DateOrder,
  type Strategy,
  type Decision,
  type Field,
} from "./csv";
import { exportBackup, parseBackup, planRestore, type Backup } from "./backup";
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: type + ";charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
type Props = {
  data: Snapshot;
  filtered: JobApplication[];
  selected: JobApplication[];
  preferences: NonNullable<PortableState["preferences"]>;
  demo: boolean;
  close: () => void;
  restored: () => void;
  commit: (plan: (current: Snapshot) => Changes) => Promise<void>;
};
export function Portability({
  data,
  filtered,
  selected,
  preferences,
  demo,
  close,
  restored,
  commit,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"export" | "csv" | "json">("export");
  const [exclude, setExclude] = useState<Field[]>([]);
  const [parsed, setParsed] = useState<Parsed>();
  const [mapping, setMapping] = useState<Mapping>({});
  const [order, setOrder] = useState<DateOrder>("DMY");
  const [strategy, setStrategy] = useState<Strategy>("review");
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [backup, setBackup] = useState<Backup>();
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filename, setFilename] = useState("");
  const [page, setPage] = useState(0);
  const loadVersion = useRef({ current: 0 });
  useEffect(() => {
    const el = dialog.current!;
    const token = loadVersion.current;
    el.showModal();
    return () => {
      el.close();
      token.current++;
    };
  }, []);
  const rows = useMemo(
    () => (parsed ? previewCsv(parsed, mapping, order) : []),
    [parsed, mapping, order],
  );
  const preview = useMemo(
    () => evaluateImport(data, rows, strategy, decisions).preview,
    [data, rows, strategy, decisions],
  );
  const blocked = preview.filter((p) => p.issue);
  const counts = preview.reduce(
    (total, p) => {
      if (!p.issue) total[p.outcome]++;
      return total;
    },
    { create: 0, update: 0, skip: 0 },
  );
  const mappingError =
    mapping.company === undefined ||
    mapping.role === undefined ||
    new Set(Object.values(mapping)).size !== Object.values(mapping).length;
  const restoreError = useMemo(() => {
    if (!backup) return "";
    try {
      planRestore(data, backup, mode);
      return "";
    } catch (e) {
      return errorText(e);
    }
  }, [backup, data, mode]);
  async function load(file: File) {
    const version = ++loadVersion.current.current;
    setError("");
    setParsed(undefined);
    setBackup(undefined);
    setDecisions({});
    setConfirmation("");
    setFilename(file.name);
    setPage(0);
    try {
      const content = await file.text();
      if (version !== loadVersion.current.current) return;
      if (tab === "csv") {
        const result = parseCsv(content);
        setParsed(result);
        setMapping(result.mapping);
      } else setBackup(parseBackup(content));
    } catch (e) {
      if (version === loadVersion.current.current) setError(errorText(e));
    }
  }
  async function apply(plan: (current: Snapshot) => Changes, restore = false) {
    setBusy(true);
    setError("");
    try {
      await commit(plan);
      if (restore) restored();
      close();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function changeTab(next: typeof tab) {
    loadVersion.current.current++;
    setTab(next);
    setError("");
    setFilename("");
    setParsed(undefined);
    setBackup(undefined);
    setConfirmation("");
  }
  function exportFile(name: string, content: () => string, type: string) {
    setError("");
    try {
      download(name, content(), type);
    } catch (e) {
      setError(errorText(e));
    }
  }
  const csv = (jobs: JobApplication[], name: string) =>
    exportFile(
      "careerlens-" + name + ".csv",
      () => exportCsv(jobs, exclude),
      "text/csv",
    );
  return (
    <dialog
      ref={dialog}
      className="portability"
      aria-label="Data portability"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="panelhead">
        <div>
          <h2>Data portability</h2>
          <small>
            {demo ? "Demo workspace only" : "Personal workspace · Local files"}
          </small>
        </div>
        <button
          disabled={busy}
          onClick={close}
          aria-label="Close data portability"
        >
          <X />
        </button>
      </div>
      <div className="port-body">
        <div className="tabs" role="group" aria-label="Portability options">
          {(
            [
              ["export", "Export"],
              ["csv", "Import CSV"],
              ["json", "Restore JSON"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              disabled={busy}
              aria-pressed={tab === key}
              onClick={() => changeTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "export" ? (
          <>
            <h3>CSV spreadsheets</h3>
            <p>
              Choose records and optionally exclude sensitive columns.
              Spreadsheet formula protection is applied to exported text.
            </p>
            <details>
              <summary>Exclude sensitive fields ({exclude.length})</summary>
              <div className="export-fields">
                {sensitive.map((f) => (
                  <label key={f}>
                    <input
                      type="checkbox"
                      checked={exclude.includes(f)}
                      onChange={(e) =>
                        setExclude((old) =>
                          e.target.checked
                            ? [...old, f]
                            : old.filter((x) => x !== f),
                        )
                      }
                    />{" "}
                    {f}
                  </label>
                ))}
              </div>
            </details>
            <div className="export-actions">
              <button onClick={() => csv(data.jobs, "all")}>
                <Download />
                All applications ({data.jobs.length})
              </button>
              <button
                disabled={!selected.length}
                onClick={() => csv(selected, "selected")}
              >
                <Download />
                Selected ({selected.length})
              </button>
              <button onClick={() => csv(filtered, "filtered")}>
                <Download />
                Filtered ({filtered.length})
              </button>
              <button
                onClick={() =>
                  exportFile(
                    "careerlens-template.csv",
                    () => exportCsv([]),
                    "text/csv",
                  )
                }
              >
                <Download />
                Blank CSV template
              </button>
              <button
                onClick={() =>
                  exportFile(
                    "careerlens-activities.csv",
                    () => exportActivities(data.activities, exclude.length > 0),
                    "text/csv",
                  )
                }
              >
                <Download />
                Activity history ({data.activities.length})
              </button>
            </div>
            <h3>Complete JSON backup</h3>
            <p>
              Includes all application records, history, preferences and
              permitted email matching identifiers. Keep this file private.
            </p>
            <button
              className="primary"
              onClick={() =>
                exportFile(
                  "careerlens-backup.json",
                  () => exportBackup(data, preferences),
                  "application/json",
                )
              }
            >
              <Download />
              Download JSON backup
            </button>
          </>
        ) : (
          <>
            <label
              className="filedrop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f && !busy) void load(f);
              }}
            >
              <Upload size={24} />
              <span>
                {filename ||
                  "Choose or drop a " +
                    (tab === "csv" ? "CSV spreadsheet" : "JSON backup")}
              </span>
              <input
                type="file"
                accept={
                  tab === "csv"
                    ? ".csv,.tsv,text/csv,text/tab-separated-values"
                    : ".json,application/json"
                }
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void load(f);
                }}
              />
            </label>
            {tab === "csv" && parsed && (
              <>
                <p>
                  {rows.length} data rows · Delimiter{" "}
                  {parsed.delimiter === "\t" ? "Tab" : parsed.delimiter}
                </p>
                {parsed.errors.map((e, i) => (
                  <p key={i} role="alert">
                    {e}
                  </p>
                ))}
                <details open>
                  <summary>Column mapping</summary>
                  <div className="mapping">
                    {fields.map((f) => (
                      <label key={f}>
                        {f}
                        {f === "company" || f === "role" ? " *" : ""}
                        <select
                          aria-label={"Map " + f}
                          value={mapping[f] ?? ""}
                          disabled={busy}
                          onChange={(e) => {
                            const v = e.target.value;
                            setMapping((old) => ({
                              ...old,
                              [f]: v === "" ? undefined : Number(v),
                            }));
                            setDecisions({});
                            setPage(0);
                          }}
                        >
                          <option value="">Ignore</option>
                          {parsed.headers.map((h, i) => (
                            <option key={i} value={i}>
                              {h || "Unnamed column"} ({i + 1})
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </details>
                {mappingError && (
                  <p role="alert">
                    Map Company and Job title and use each source column at most
                    once.
                  </p>
                )}
                <div className="port-options">
                  <label>
                    Date order for non-ISO dates
                    <select
                      value={order}
                      onChange={(e) => {
                        setOrder(e.target.value as DateOrder);
                        setDecisions({});
                      }}
                    >
                      <option value="DMY">Day / month / year</option>
                      <option value="MDY">Month / day / year</option>
                    </select>
                  </label>
                  <label>
                    Duplicate strategy
                    <select
                      value={strategy}
                      onChange={(e) => {
                        setStrategy(e.target.value as Strategy);
                        setDecisions({});
                      }}
                    >
                      <option value="review">
                        Review conflicts individually
                      </option>
                      <option value="skip">Skip existing records</option>
                      <option value="update">Update exact matches</option>
                      <option value="separate">
                        Import as separate records
                      </option>
                    </select>
                  </label>
                </div>
                <h3>Import preview</h3>
                <p>
                  {rows.length - blocked.length} ready · {blocked.length} need
                  attention
                </p>
                <p>
                  {counts.create} new · {counts.update} updates · {counts.skip}{" "}
                  skipped
                </p>
                <div className="previewrows">
                  {preview
                    .slice(page * 50, (page + 1) * 50)
                    .map(({ row, found, issue }) => (
                      <section key={row.line}>
                        <b>
                          Row {row.line} ·{" "}
                          {row.job
                            ? row.job.company + " — " + row.job.role
                            : "Invalid record"}
                        </b>
                        {row.job && (
                          <details>
                            <summary>View mapped values</summary>
                            <dl>
                              {fields
                                .filter((f) => row.job?.[f] !== undefined)
                                .map((f) => (
                                  <div key={f}>
                                    <dt>{f}</dt>
                                    <dd>
                                      {Array.isArray(row.job![f])
                                        ? (row.job![f] as string[]).join(", ")
                                        : String(row.job![f])}
                                    </dd>
                                  </div>
                                ))}
                            </dl>
                          </details>
                        )}
                        {row.errors.map((e, i) => (
                          <p key={i} role="alert">
                            {e}
                          </p>
                        ))}
                        {!!found.length && (
                          <>
                            <p>
                              Possible matches:{" "}
                              {found
                                .map(
                                  (m) =>
                                    m.job.company +
                                    " / " +
                                    m.job.role +
                                    " (" +
                                    (m.job.reference ?? m.job.id) +
                                    ")" +
                                    (m.strong ? "" : " — similar title"),
                                )
                                .join("; ")}
                            </p>
                            <label>
                              Resolve row {row.line}
                              <select
                                value={
                                  decisions[row.line]?.action === "update"
                                    ? "update:" + decisions[row.line]?.id
                                    : (decisions[row.line]?.action ?? "")
                                }
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setDecisions((old) => {
                                    const next = { ...old };
                                    if (!v) delete next[row.line];
                                    else
                                      next[row.line] = v.startsWith("update:")
                                        ? { action: "update", id: v.slice(7) }
                                        : { action: v as "skip" | "separate" };
                                    return next;
                                  });
                                }}
                              >
                                <option value="">Use strategy</option>
                                <option value="skip">Skip</option>
                                <option value="separate">Keep separate</option>
                                {found.map((m) => (
                                  <option
                                    key={m.job.id}
                                    value={"update:" + m.job.id}
                                  >
                                    Update {m.job.company} / {m.job.role} (
                                    {m.job.reference ?? m.job.id})
                                  </option>
                                ))}
                              </select>
                            </label>
                          </>
                        )}
                        {issue && !row.errors.length && (
                          <p role="alert">{issue}</p>
                        )}
                      </section>
                    ))}
                </div>
                <div className="port-options">
                  <button
                    disabled={page === 0}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous rows
                  </button>
                  <span>
                    Page {page + 1} of{" "}
                    {Math.max(1, Math.ceil(rows.length / 50))}
                  </span>
                  <button
                    disabled={(page + 1) * 50 >= rows.length}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next rows
                  </button>
                </div>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    blocked.length > 0 ||
                    mappingError ||
                    parsed.errors.length > 0 ||
                    !rows.length
                  }
                  onClick={() =>
                    void apply((current) =>
                      planImport(current, rows, strategy, decisions),
                    )
                  }
                >
                  Confirm CSV import
                </button>
              </>
            )}
            {tab === "json" && backup && (
              <>
                <h3>Backup preview</h3>
                <p>
                  {backup.jobs.length} applications · {backup.activities.length}{" "}
                  activities · {backup.portable.emailMatches.length} email
                  matches
                </p>
                <p>Exported {new Date(backup.exportedAt).toLocaleString()}</p>
                <label>
                  Restore method
                  <select
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value as typeof mode);
                      setConfirmation("");
                    }}
                  >
                    <option value="merge">Merge by application ID</option>
                    <option value="replace">Replace entire workspace</option>
                  </select>
                </label>
                <p>
                  {mode === "merge"
                    ? "Matching IDs are replaced with the backup records and their history. Other local applications are retained."
                    : "All existing applications, history and matching records will be replaced."}
                </p>
                {mode === "replace" && (
                  <label>
                    Type REPLACE to confirm
                    <input
                      value={confirmation}
                      onChange={(e) => setConfirmation(e.target.value)}
                    />
                  </label>
                )}
                {restoreError && <p role="alert">{restoreError}</p>}
                <button
                  className="primary"
                  disabled={
                    busy ||
                    !!restoreError ||
                    (mode === "replace" && confirmation !== "REPLACE")
                  }
                  onClick={() =>
                    void apply(
                      (current) => planRestore(current, backup, mode),
                      true,
                    )
                  }
                >
                  Confirm JSON restore
                </button>
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Saving local data…</p>}
      </div>
    </dialog>
  );
}
