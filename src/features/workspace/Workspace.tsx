import { useState, useEffect, useRef, useMemo, lazy, Suspense } from "react";
import { create } from "zustand";
import { ZodError } from "zod";
import {
  ScanSearch,
  Columns3,
  List,
  Bell,
  Sun,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  LayoutDashboard,
  BriefcaseBusiness,
  FlaskConical,
  Undo2,
  Database,
  FolderOpen,
} from "lucide-react";
import { IndexedDBApplicationRepository } from "../../data/local";
import { demoJobs, demoActivities } from "../../data/demo";
import {
  statuses,
  terminalStatuses,
  type Snapshot,
  type JobApplication,
  type Draft,
  type Status,
} from "../../domain/application";
import { ApplicationService, type Undo } from "../../domain/service";

import type { Changes } from "../../domain/application";
import { Board, Table } from "./Views";
import type { ExtractionResult } from "../../domain/job-extraction";
import { Panel } from "./Panel";
import {
  choices,
  selectJobs,
  localDate,
  type Filters,
  type SortKey,
} from "./query";
import "./workspace.css";

const AnalyticsDashboard = lazy(() =>
  import("../analytics/AnalyticsDashboard").then((module) => ({
    default: module.AnalyticsDashboard,
  })),
);
const EmailPanel = lazy(() =>
  import("../email/EmailPanel").then((module) => ({
    default: module.EmailPanel,
  })),
);
const ExtractionDialog = lazy(() =>
  import("../extraction/ExtractionDialog").then((module) => ({
    default: module.ExtractionDialog,
  })),
);
const Portability = lazy(() =>
  import("../portability/Portability").then((module) => ({
    default: module.Portability,
  })),
);
const defaultLayout = () => ({
  dark: window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false,
  table: false,
});
const useLayout = create<{ dark: boolean; table: boolean }>(defaultLayout);
function message(err: unknown) {
  if (err instanceof ZodError)
    return err.issues
      .map((i) => i.path.join(".") + " — " + i.message)
      .join(" · ");
  if (err instanceof Error && err.name === "Error") return err.message;
  return "Local storage unavailable. Check browser permissions and free space, then reload.";
}
export function Workspace({ demo }: { demo: boolean }) {
  const [analytics, setAnalytics] = useState(() =>
    ["#analytics", "#demo-analytics"].includes(window.location.hash),
  );
  const [extraction, setExtraction] = useState(
    () => window.location.hash === "#capture",
  );
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailLoaded, setEmailLoaded] = useState(false);
  const [extracted, setExtracted] = useState<ExtractionResult>();
  const [portability, setPortability] = useState(false);
  const [data, setData] = useState<Snapshot>();
  const service = useRef<ApplicationService | null>(null);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState(localDate);
  const [panel, setPanel] = useState<JobApplication | "new">();
  const [undo, setUndo] = useState<Undo>();
  const [filters, setFilters] = useState<Filters>({});
  const [mobile, setMobile] = useState(false);
  const [due, setDue] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("updatedAt");
  const [desc, setDesc] = useState(true);
  const { dark, table } = useLayout();
  useEffect(() => {
    let live = true;
    const repo = demo
      ? new IndexedDBApplicationRepository(
          "careerlens:demo",
          demoJobs,
          demoActivities,
        )
      : new IndexedDBApplicationRepository();
    const api = (service.current = new ApplicationService(
      repo,
      demo ? "demo" : "manual",
    ));
    api
      .read()
      .then((result) => {
        if (live) {
          setData(result);
          useLayout.setState(result.portable?.preferences ?? defaultLayout());
        }
      })
      .catch((err) => {
        if (live) setError(message(err));
      });
    const timer = setInterval(() => setToday(localDate()), 30000);
    return () => {
      live = false;
      repo.close();
      clearInterval(timer);
    };
  }, [demo]);
  async function run(
    operation: (api: ApplicationService) => Promise<Undo | void>,
  ) {
    const api = service.current;
    if (!api || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const action = await operation(api);
      setUndo(() => action || undefined);
      setPanel(undefined);
      setExtracted(undefined);
      setSelected([]);
      setData(await api.read());
    } catch (err) {
      setError(message(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function commitPortability(
    plan: (current: Snapshot) => Changes,
    resetView = false,
  ) {
    const api = service.current;
    if (!api || !data || lock.current)
      throw new Error("Workspace is busy. Try again.");
    lock.current = true;
    setBusy(true);
    try {
      await api.applyPortability(data, plan);
      const result = await api.read();
      setData(result);
      setUndo(undefined);
      if (resetView) {
        setSelected([]);
        setFilters({});
        setDue(false);
      }
      useLayout.setState(result.portable?.preferences ?? defaultLayout());
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function changeLayout(next: { dark: boolean; table: boolean }) {
    const api = service.current;
    if (!api || !data || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await api.applyPortability(data, (current) => ({
        portable: {
          ...current.portable,
          preferences: next,
          emailMatches: current.portable?.emailMatches ?? [],
        },
      }));
      useLayout.setState(next);
      setData(await api.read());
    } catch (err) {
      setError(message(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const jobs = useMemo(() => data?.jobs ?? [], [data]);
  const reminders = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.followUp && j.followUp <= today && !terminalStatuses.has(j.status),
      ),
    [jobs, today],
  );
  const rows = useMemo(
    () => selectJobs(due ? reminders : jobs, filters, sort, desc),
    [due, reminders, jobs, filters, sort, desc],
  );
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const targets = rows.filter((j) => selectedIds.has(j.id));
  function filter(next: Filters) {
    setFilters(next);
    setSelected([]);
  }
  function showDue(value: boolean) {
    setAnalytics(false);
    setDue(value);
    filter({});
    setMobile(false);
  }
  function open(j: JobApplication | "new") {
    if (!busy) {
      setError("");
      setExtracted(undefined);
      setPanel(j);
    }
  }
  function move(job: JobApplication, status: Status) {
    if (job.status !== status) void run((api) => api.update([job], { status }));
  }
  function remove(group: JobApplication[]) {
    if (
      window.confirm(
        "Delete " + group.length + " application(s) and their history?",
      )
    )
      void run((api) => api.delete(group));
  }
  const props = {
    rows,
    open,
    move,
    selected: selectedIds,
    today,
    busy,
    toggle: (id: string) =>
      setSelected((ids) =>
        ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
      ),
  };
  function save(draft: Draft, confirmed: boolean) {
    void run(async (api) => {
      if (panel && panel !== "new")
        return api.update([panel], draft, confirmed);
      await api.create(draft, confirmed);
      showDue(false);
    });
  }
  return (
    <div className={"workspace" + (dark ? " night" : "")}>
      <aside className={mobile ? "expanded" : ""}>
        <div className="brand">
          <ScanSearch size={30} />
          CareerLens
          <button
            className="mobile"
            aria-label="Navigation and filters"
            aria-expanded={mobile}
            onClick={() => setMobile(!mobile)}
          >
            <SlidersHorizontal />
          </button>
        </div>
        <div className="sidebody">
          <h4>{demo ? "Demo workspace" : "Workspace"}</h4>
          <button
            className={!analytics && !due ? "active" : ""}
            onClick={() => showDue(false)}
          >
            <BriefcaseBusiness />
            Applications <span>{jobs.length}</span>
          </button>
          <button
            className={!analytics && due ? "active" : ""}
            onClick={() => showDue(true)}
          >
            <Bell />
            Follow-ups due <span>{reminders.length}</span>
          </button>
          <button
            className={analytics ? "active" : ""}
            onClick={() => {
              setAnalytics(true);
              setMobile(false);
            }}
          >
            <LayoutDashboard />
            Analytics
          </button>
          {!analytics && (
            <>
              <h4>
                Filters <button onClick={() => filter({})}>Clear</button>
              </h4>
              {(Object.keys(choices) as (keyof typeof choices)[]).map((k) => {
                const options =
                  k === "status"
                    ? statuses
                    : Array.from(
                        new Set(jobs.map((j) => j[k]).filter(Boolean)),
                      ).sort();
                return (
                  <label key={k}>
                    {choices[k]}
                    <select
                      value={filters[k] ?? ""}
                      onChange={(e) =>
                        filter({ ...filters, [k]: e.target.value })
                      }
                    >
                      <option value="">All</option>
                      {options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                );
              })}
              <label>
                Applied from
                <input
                  type="date"
                  value={filters.from ?? ""}
                  onChange={(e) => filter({ ...filters, from: e.target.value })}
                />
              </label>
              <label>
                Applied through
                <input
                  type="date"
                  value={filters.to ?? ""}
                  onChange={(e) => filter({ ...filters, to: e.target.value })}
                />
              </label>
              <button
                className="mobile primary"
                onClick={() => setMobile(false)}
              >
                Show {rows.length} results
              </button>
            </>
          )}
          <h4>Explore</h4>
          <a href={demo ? "#personal" : "#demo"}>
            <FlaskConical />
            {demo ? "My workspace" : "Try demo data"}
          </a>
          <a href="#sample">
            <LayoutDashboard />
            Sample dashboard
          </a>
          <a
            href={import.meta.env.BASE_URL + "privacy.html"}
            target="_blank"
            rel="noreferrer"
          >
            Privacy and local data
          </a>
        </div>
      </aside>
      <main>
        <div className="topline">
          <small>
            <Database size={15} />
            {demo
              ? "Demo mode · Fictional data"
              : "Personal · Stored in this browser"}
          </small>
          <button disabled={!data || busy} onClick={() => setPortability(true)}>
            Import / export
          </button>
          <button
            aria-label={dark ? "Light mode" : "Dark mode"}
            disabled={!data || busy}
            onClick={() => void changeLayout({ dark: !dark, table })}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </div>
        {analytics ? (
          <>
            <button
              className="mobile extract-trigger"
              onClick={() => showDue(false)}
            >
              Back to applications
            </button>
            {data ? (
              <Suspense fallback={<p role="status">Opening analytics…</p>}>
                <AnalyticsDashboard
                  data={data}
                  today={today}
                  demo={demo}
                  commit={commitPortability}
                />
              </Suspense>
            ) : error ? (
              <p role="alert">{error}</p>
            ) : (
              <p>Loading applications…</p>
            )}
          </>
        ) : (
          <>
            <div className="heading">
              <h1>
                {due ? "Follow-ups due" : "Applications"}{" "}
                <span>{rows.length}</span>
              </h1>
              <button
                className="primary"
                disabled={!data || busy}
                onClick={() => open("new")}
              >
                <Plus size={18} />
                Add application
              </button>
            </div>
            <div className="workspace-actions">
              <button
                className="extract-trigger"
                onClick={() => setAnalytics(true)}
              >
                View analytics
              </button>
              <button
                className="extract-trigger"
                disabled={!data || busy}
                onClick={() => {
                  setEmailLoaded(true);
                  setEmailOpen(true);
                }}
              >
                Email updates
              </button>
              <button
                className="extract-trigger"
                disabled={!data || busy}
                onClick={() => setExtraction(true)}
              >
                Extract job advertisement
              </button>
            </div>
            {demo && (
              <div className="notice">
                Demo changes stay separate.{" "}
                <a href="#personal">Return to personal workspace</a>
              </div>
            )}
            {!due && reminders.length > 0 && (
              <button className="notice" onClick={() => showDue(true)}>
                <Bell size={16} />
                {reminders.length} follow-ups due or overdue
              </button>
            )}
            <div className="tools">
              <div className="tabs">
                <button
                  aria-pressed={!table}
                  disabled={!data || busy}
                  onClick={() => void changeLayout({ dark, table: false })}
                >
                  <Columns3 />
                  Board
                </button>
                <button
                  aria-pressed={table}
                  disabled={!data || busy}
                  onClick={() => void changeLayout({ dark, table: true })}
                >
                  <List />
                  Table
                </button>
              </div>
              <label className="search">
                <Search size={17} />
                <input
                  type="search"
                  aria-label="Search applications"
                  placeholder="Search applications, tags…"
                  value={filters.search ?? ""}
                  onChange={(e) =>
                    filter({ ...filters, search: e.target.value })
                  }
                />
              </label>
            </div>
            {error && !panel && (
              <div role="alert">
                {error}{" "}
                <button onClick={() => location.reload()}>Reload</button>
              </div>
            )}
            {undo && (
              <div role="status">
                <button disabled={busy} onClick={() => run(undo)}>
                  <Undo2 size={16} />
                  Undo last change
                </button>
              </div>
            )}
            {!data ? (
              !error && <p>Opening local workspace…</p>
            ) : !rows.length ? (
              <section className="empty">
                <FolderOpen size={42} />
                <h2>
                  {!jobs.length
                    ? "Start your job search"
                    : Object.values(filters).some(Boolean)
                      ? "No matching applications"
                      : "You’re all caught up"}
                </h2>
                {!jobs.length ? (
                  <>
                    <p>
                      Save a job to track its progress, notes and next steps.
                    </p>
                    {!demo && <a href="#demo">Explore the demo board →</a>}
                  </>
                ) : (
                  <button onClick={() => showDue(false)}>
                    Show all applications
                  </button>
                )}
              </section>
            ) : (
              <>
                <div className="bulk">
                  <label>
                    <input
                      type="checkbox"
                      checked={targets.length === rows.length}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked ? rows.map((j) => j.id) : [],
                        )
                      }
                    />
                    {selected.length
                      ? selected.length + " selected"
                      : "Select all results"}
                  </label>
                  {!!targets.length && (
                    <>
                      <select
                        disabled={busy}
                        aria-label="Bulk status"
                        value=""
                        onChange={(e) => {
                          const status = e.target.value as Status;
                          if (status)
                            void run((api) => api.update(targets, { status }));
                        }}
                      >
                        <option value="">Change status…</option>
                        {statuses.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <button
                        disabled={busy}
                        onClick={() => {
                          const cv = prompt(
                            "Set CV version for selected applications (blank clears it)",
                          );
                          if (cv !== null)
                            void run((api) =>
                              api.update(targets, {
                                cvVersion: cv.trim() || undefined,
                              }),
                            );
                        }}
                      >
                        Set CV
                      </button>
                      <button
                        disabled={busy}
                        className="danger"
                        onClick={() => remove(targets)}
                      >
                        Delete selected
                      </button>
                    </>
                  )}
                </div>
                {table ? (
                  <Table
                    key={JSON.stringify([filters, due, sort, desc])}
                    {...props}
                    sort={sort}
                    desc={desc}
                    order={(k) => {
                      setSort(k);
                      setDesc(k === sort ? !desc : false);
                    }}
                  />
                ) : (
                  <Board key={JSON.stringify([filters, due])} {...props} />
                )}
              </>
            )}
          </>
        )}
      </main>
      {emailLoaded && data && (
        <Suspense fallback={<p role="status">Opening email settings…</p>}>
          <EmailPanel
            open={emailOpen}
            close={() => setEmailOpen(false)}
            demo={demo}
            data={data}
            commit={commitPortability}
          />
        </Suspense>
      )}
      {portability && data && (
        <Suspense fallback={<p role="status">Opening data portability…</p>}>
          <Portability
            data={data}
            filtered={rows}
            selected={targets}
            preferences={{ dark, table }}
            demo={demo}
            close={() => setPortability(false)}
            restored={() => {
              setEmailOpen(false);
              setEmailLoaded(false);
            }}
            commit={(plan) => commitPortability(plan, true)}
          />
        </Suspense>
      )}
      {extraction && data && (
        <Suspense fallback={<p role="status">Opening extraction…</p>}>
          <ExtractionDialog
            demo={demo}
            close={() => setExtraction(false)}
            review={(result) => {
              setExtraction(false);
              setExtracted(result);
              setPanel("new");
              setError("");
            }}
          />
        </Suspense>
      )}
      {panel && data && (
        <Panel
          extracted={extracted}
          job={panel === "new" ? undefined : panel}
          data={data}
          demo={demo}
          close={() => {
            setPanel(undefined);
            setExtracted(undefined);
            setError("");
          }}
          save={save}
          remove={() => panel !== "new" && remove([panel])}
          error={error}
          busy={busy}
        />
      )}
    </div>
  );
}
