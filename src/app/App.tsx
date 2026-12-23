import { Workspace } from "../features/workspace/Workspace";
import { useEffect, useState, useSyncExternalStore } from "react";
import { create } from "zustand";
import {
  BriefcaseBusiness,
  LayoutDashboard,
  CalendarDays,
  ScanSearch,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";
import { demoRepository, demoEnd } from "../data/demo";
import type { Application } from "../domain/application";
import { Overview } from "../features/overview/Overview";
import { Applications } from "../features/applications/Applications";
import { summarize } from "../features/overview/summary";

const usePeriod = create<{ weeks: number; setWeeks: (weeks: number) => void }>(
  (set) => ({ weeks: 12, setWeeks: (weeks) => set({ weeks }) }),
);
function SampleDashboard() {
  const [all, setAll] = useState(false);
  const [rows, setRows] = useState<Application[]>([]);
  const { weeks, setWeeks } = usePeriod();
  useEffect(() => {
    void demoRepository.list().then(setRows);
  }, []);
  const summary = summarize(rows, demoEnd, weeks);
  return (
    <>
      <header>
        <div className="wrap flex flex-wrap items-center justify-between">
          <div className="logo">
            <ScanSearch size={35} color="#375efa" strokeWidth={2.4} />
            CareerLens
          </div>
          <nav className="flex gap-6">
            {[LayoutDashboard, BriefcaseBusiness].map((Icon, i) => (
              <button
                key={i}
                aria-current={all === Boolean(i) ? "page" : undefined}
                onClick={() => setAll(Boolean(i))}
              >
                <Icon size={18} />
                {i ? "Applications" : "Dashboard"}
              </button>
            ))}
          </nav>
          <a className="control" href="#personal">
            My workspace
          </a>
          <span className="demo">
            <ShieldCheck size={16} />
            Demo mode
          </span>
        </div>
      </header>
      <main className="wrap grid gap-5">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-1">
          <div>
            <h1>{all ? "Applications" : "Dashboard"}</h1>
            <p>Sample data for the {weeks} weeks ending 28 June 2026</p>
          </div>
          <label className="control relative">
            <CalendarDays size={17} />
            Last {weeks} weeks
            <ChevronDown size={16} />
            <select
              className="absolute inset-0 opacity-0 w-full"
              aria-label="Date range"
              value={weeks}
              onChange={(e) => setWeeks(Number(e.target.value))}
            >
              {[4, 8, 12].map((n) => (
                <option key={n} value={n}>
                  Last {n} weeks
                </option>
              ))}
            </select>
          </label>
        </div>
        {rows.length > 0 && (
          <>
            {!all && <Overview summary={summary} />}
            <Applications
              key={String(all)}
              rows={summary.rows}
              onViewAll={all ? undefined : () => setAll(true)}
            />
          </>
        )}
      </main>
    </>
  );
}

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  if (hash === "#sample") return <SampleDashboard />;
  return (
    <Workspace
      key={hash}
      demo={hash === "#demo" || hash === "#demo-analytics"}
    />
  );
}
