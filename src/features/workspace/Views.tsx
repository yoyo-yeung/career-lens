import { useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  CalendarClock,
  MapPin,
  GripVertical,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  statuses,
  terminalStatuses,
  type JobApplication,
  type Status,
} from "../../domain/application";
import type { SortKey } from "./query";
const columns = {
  company: "Company",
  role: "Job title",
  status: "Status",
  location: "Location",
  applied: "Applied",
  followUp: "Follow-up",
  updatedAt: "Updated",
};
const hues = [218, 236, 187, 265, 320, 34, 282, 155, 133, 357, 210];
type Props = {
  rows: JobApplication[];
  open: (j: JobApplication) => void;
  move: (j: JobApplication, s: Status) => void;
  selected: ReadonlySet<string>;
  toggle: (id: string) => void;
  today: string;
  busy: boolean;
};
function StatusPicker({
  job,
  move,
  busy,
}: {
  job: JobApplication;
  move: Props["move"];
  busy: boolean;
}) {
  return (
    <select
      disabled={busy}
      className="picker"
      aria-label={"Status for " + job.company + " " + job.role}
      value={job.status}
      onChange={(e) => move(job, e.target.value as Status)}
    >
      {statuses.map((s) => (
        <option key={s}>{s}</option>
      ))}
    </select>
  );
}
function box(job: JobApplication, p: Props) {
  return (
    <input
      type="checkbox"
      aria-label={"Select " + job.company + " " + job.role}
      checked={p.selected.has(job.id)}
      onChange={() => p.toggle(job.id)}
    />
  );
}
function logo(j: JobApplication) {
  return (
    <span
      className="monogram"
      aria-hidden="true"
      style={{
        background: "hsl(" + j.company.charCodeAt(0) * 47 + " 52% 42%)",
      }}
    >
      {j.company.slice(0, 1).toUpperCase()}
    </span>
  );
}
export function Board(p: Props) {
  const board = useRef<HTMLDivElement>(null);
  const [limits, setLimits] = useState<Partial<Record<Status, number>>>({});
  const grouped = useMemo(() => {
    const groups = new Map<Status, JobApplication[]>();
    for (const job of p.rows) {
      const group = groups.get(job.status) ?? [];
      group.push(job);
      groups.set(job.status, group);
    }
    return groups;
  }, [p.rows]);
  return (
    <>
      <div className="boardnav">
        <label>
          Jump to status
          <select
            aria-label="Jump to status"
            defaultValue=""
            onChange={(e) => {
              const el = board.current;
              const lane =
                el?.children[statuses.indexOf(e.target.value as Status)];
              if (el && lane)
                el.scrollBy({
                  left:
                    lane.getBoundingClientRect().left -
                    el.getBoundingClientRect().left,
                });
              e.target.value = "";
            }}
          >
            <option value="" disabled>
              Choose column
            </option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button
          aria-label="Previous columns"
          onClick={() => board.current?.scrollBy({ left: -280 })}
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Next columns"
          onClick={() => board.current?.scrollBy({ left: 280 })}
        >
          <ChevronRight />
        </button>
      </div>
      <div
        ref={board}
        className="board"
        tabIndex={0}
        aria-label="Application board"
      >
        {statuses.map((s, i) => {
          const group = grouped.get(s) ?? [];
          const limit = limits[s] ?? 50;
          return (
            <section
              key={s}
              className="lane"
              aria-label={s}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const job = p.rows.find(
                  (j) =>
                    j.id === e.dataTransfer.getData("application/x-careerlens"),
                );
                if (job && !p.busy) p.move(job, s);
              }}
            >
              <h3>
                <span
                  className="dot"
                  style={{ background: "hsl(" + hues[i] + " 72% 55%)" }}
                />
                {s}
                <small>{group.length}</small>
              </h3>
              {group.slice(0, limit).map((j) => (
                <article
                  key={j.id}
                  draggable={!p.busy}
                  onDragStart={(e) =>
                    e.dataTransfer.setData("application/x-careerlens", j.id)
                  }
                >
                  <div className="flex items-center gap-2">
                    {logo(j)}
                    <button className="title" onClick={() => p.open(j)}>
                      {j.company}
                    </button>
                    {box(j, p)}
                    <GripVertical size={15} />
                  </div>
                  <button className="jobtitle" onClick={() => p.open(j)}>
                    {j.role}
                  </button>
                  {(j.location || j.arrangement) && (
                    <small>
                      <MapPin size={14} />
                      {[...new Set([j.location, j.arrangement])]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  )}
                  <div className="flex gap-1 flex-wrap">
                    {j.tags.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </div>
                  {j.followUp && (
                    <small
                      className={
                        j.followUp <= p.today && !terminalStatuses.has(j.status)
                          ? "due"
                          : ""
                      }
                    >
                      <CalendarClock size={15} />
                      {j.followUp}
                    </small>
                  )}
                  <StatusPicker job={j} move={p.move} busy={p.busy} />
                </article>
              ))}
              {group.length > limit && (
                <button
                  onClick={() =>
                    setLimits((old) => ({ ...old, [s]: limit + 50 }))
                  }
                >
                  Show more {s} ({group.length - limit} remaining)
                </button>
              )}
              {!group.length && (
                <div className="drop">Drop an application here</div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
export function Table(
  p: Props & { sort: SortKey; desc: boolean; order: (key: SortKey) => void },
) {
  const [page, setPage] = useState(0);
  const pageSize = 100;
  const lastPage = Math.max(0, Math.ceil(p.rows.length / pageSize) - 1);
  const current = Math.min(page, lastPage);
  const start = current * pageSize;
  return (
    <div>
      <div className="gridwrap">
        <table>
          <thead>
            <tr>
              <th aria-label="Selection" />
              {(Object.keys(columns) as SortKey[]).map((k) => (
                <th
                  key={k}
                  aria-sort={
                    p.sort === k
                      ? p.desc
                        ? "descending"
                        : "ascending"
                      : "none"
                  }
                >
                  <button onClick={() => p.order(k)}>
                    {columns[k]}
                    {p.sort === k ? (
                      p.desc ? (
                        " ↓"
                      ) : (
                        " ↑"
                      )
                    ) : (
                      <ArrowUpDown size={13} />
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.slice(start, start + pageSize).map((j) => (
              <tr key={j.id}>
                <td>{box(j, p)}</td>
                <td>
                  <button onClick={() => p.open(j)}>
                    {logo(j)}
                    {j.company}
                  </button>
                </td>
                <td>
                  <button onClick={() => p.open(j)}>{j.role}</button>
                </td>
                <td>
                  <StatusPicker job={j} move={p.move} busy={p.busy} />
                </td>
                <td>{j.location ?? "—"}</td>
                <td>{j.applied ?? "—"}</td>
                <td
                  className={
                    j.followUp &&
                    j.followUp <= p.today &&
                    !terminalStatuses.has(j.status)
                      ? "due"
                      : ""
                  }
                >
                  {j.followUp ?? "—"}
                </td>
                <td>{new Date(j.updatedAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lastPage > 0 && (
        <div
          role="navigation"
          className="boardnav table-pagination"
          aria-label="Application table pagination"
        >
          <button disabled={current === 0} onClick={() => setPage(current - 1)}>
            Previous page
          </button>
          <span role="status">
            {start + 1}–{Math.min(start + pageSize, p.rows.length)} of{" "}
            {p.rows.length}
          </span>
          <button
            disabled={current === lastPage}
            onClick={() => setPage(current + 1)}
          >
            Next page
          </button>
        </div>
      )}
    </div>
  );
}
