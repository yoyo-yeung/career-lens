import { useEffect, useRef, useState, type FormEvent } from "react";
import { X, Trash2, History } from "lucide-react";
import {
  statuses,
  type JobApplication,
  type Draft,
  type Snapshot,
} from "../../domain/application";
import { duplicate } from "../../domain/service";
const fields: [keyof Draft, string, string?][] = [
  ["company", "Company"],
  ["role", "Job title"],
  ["status", "Status"],
  ["applied", "Application date", "date"],
  ["followUp", "Follow-up date", "date"],
  ["deadline", "Application deadline", "date"],
  ["location", "Location"],
  ["arrangement", "Working arrangement"],
  ["source", "Application source"],
  ["cvVersion", "CV version"],
  ["tags", "Custom tags", "list"],
  ["notes", "Notes", "textarea"],
  ["url", "Job URL", "url"],
  ["reference", "Job reference"],
  ["description", "Job description", "textarea"],
  ["employmentType", "Employment type"],
  ["experienceLevel", "Experience level"],
  ["visaSponsorship", "Visa sponsorship"],
  ["requiredSkills", "Required skills", "list"],
  ["desirableSkills", "Desirable skills", "list"],
  ["salaryMin", "Advertised minimum", "number"],
  ["salaryMax", "Advertised maximum", "number"],
  ["currency", "Salary currency"],
  ["salaryPeriod", "Salary period"],
  ["expectedSalary", "Personal expected salary", "number"],
];
export function Panel({
  job,
  data,
  close,
  save,
  remove,
  error,
  busy,
  demo,
}: {
  job?: JobApplication;
  data: Snapshot;
  close: () => void;
  save: (draft: Draft, confirmed: boolean) => void;
  remove: () => void;
  error: string;
  busy: boolean;
  demo: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [match, setMatch] = useState<JobApplication>();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const draft = Object.fromEntries(
      fields.map(([k, , type]) => {
        const v = String(values.get(k) ?? "").trim();
        return [
          k,
          type === "list"
            ? [
                ...new Set(
                  v
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                ),
              ]
            : !v
              ? undefined
              : type === "number"
                ? Number(v)
                : v,
        ];
      }),
    ) as Draft;
    const found = duplicate(data.jobs, draft, job?.id);
    if (found && match?.id !== found.id) {
      setMatch(found);
      return;
    }
    save(draft, Boolean(found));
  }
  const events = data.activities
    .filter((a) => a.applicationId === job?.id)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label="Application details"
    >
      <form onSubmit={submit} onChange={() => setMatch(undefined)}>
        <div className="panelhead">
          <h2>
            {job ? "Application details" : "New application"}
            {demo ? " · Demo" : ""}
          </h2>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="fields">
          {fields.map(([key, label, type]) => {
            const value = job?.[key];
            const initial = Array.isArray(value) ? value.join(", ") : value;
            return (
              <label
                key={key}
                className={
                  type === "textarea" || type === "list" || key === "url"
                    ? "wide"
                    : ""
                }
              >
                {label}
                {key === "status" ? (
                  <select name={key} defaultValue={initial}>
                    {statuses.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                ) : type === "textarea" ? (
                  <textarea name={key} defaultValue={initial} rows={3} />
                ) : (
                  <input
                    name={key}
                    required={key === "role" || key === "company"}
                    defaultValue={initial}
                    type={type === "list" ? "text" : type}
                    min={type === "number" ? 0 : undefined}
                    step={type === "number" ? "any" : undefined}
                    placeholder={
                      type === "list" ? "Separate with commas" : undefined
                    }
                  />
                )}
              </label>
            );
          })}
          {job?.url && (
            <a className="wide" href={job.url} target="_blank" rel="noreferrer">
              Open saved job advert ↗
            </a>
          )}
        </div>
        {job && (
          <section className="history">
            <h2>
              <History size={18} />
              Timeline
            </h2>
            {events.map((a) => (
              <div key={a.id}>
                {a.description}
                {a.newStatus && !a.previousStatus ? " · " + a.newStatus : ""}
                <small>
                  {new Date(a.timestamp).toLocaleString()} · {a.source}
                </small>
              </div>
            ))}
          </section>
        )}
        <footer>
          {match && (
            <div role="alert">
              Possible duplicate of {match.role} at {match.company}. Save both
              records?
            </div>
          )}
          {error && <div role="alert">{error}</div>}
          <div className="flex justify-between gap-2">
            {job && (
              <button
                className="danger"
                type="button"
                onClick={remove}
                disabled={busy}
              >
                <Trash2 size={16} />
                Delete
              </button>
            )}
            <button className="primary ml-auto" disabled={busy}>
              {match
                ? "Save anyway"
                : job
                  ? "Save changes"
                  : "Create application"}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
