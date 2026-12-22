import Fuse from "fuse.js";
import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { stages, type Application } from "../../domain/application";
import { dateLabel } from "../overview/summary";
const colors: Record<string, string> = {
  Linear: "#5355c9",
  Figma: "#23232d",
  Stripe: "#675cff",
  Notion: "#151515",
  Spotify: "#13864a",
  Dropbox: "#1263ec",
};
export function Applications({
  rows,
  onViewAll,
}: {
  rows: Application[];
  onViewAll?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("");
  const matches = query.trim()
    ? new Fuse(rows, { keys: ["company", "role", "location"], threshold: 0.3 })
        .search(query.trim())
        .map((result) => result.item)
    : rows;
  const visible = onViewAll
    ? rows.slice(0, 5)
    : matches.filter((row) => !stage || row.stage === stage);
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap justify-between items-center gap-3 p-5 sm:px-6">
        {onViewAll ? (
          <>
            <h2>Recent applications</h2>
            <button
              className="flex items-center gap-2 font-semibold text-blue-600"
              onClick={onViewAll}
            >
              View all <ArrowRight size={16} />
            </button>
          </>
        ) : (
          <>
            <label className="control flex-1">
              <Search size={17} />
              <input
                type="search"
                aria-label="Search applications"
                placeholder="Search applications"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              className="control"
              aria-label="Filter by status"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
            >
              <option value="">All statuses</option>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </>
        )}
      </div>
      <table className="w-full text-left">
        <thead>
          <tr>
            <th>Company</th>
            <th className="hidden sm:table-cell">Role</th>
            <th className="hidden md:table-cell">Location</th>
            <th>Status</th>
            <th className="hidden sm:table-cell">Date applied</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => (
            <tr key={row.id}>
              <td>
                <div className="flex gap-3 items-center">
                  <span
                    className="mark"
                    style={{ background: colors[row.company] ?? "#374151" }}
                  >
                    {row.company[0]}
                  </span>
                  <div>
                    <b>{row.company}</b>
                    <p className="sm:hidden">
                      {row.role} · {dateLabel(row.applied)}
                    </p>
                  </div>
                </div>
              </td>
              <td className="hidden sm:table-cell">{row.role}</td>
              <td className="hidden md:table-cell">{row.location ?? "—"}</td>
              <td>
                <span className={"badge " + row.stage}>
                  <span className="dot" />
                  {row.stage}
                </span>
              </td>
              <td className="hidden sm:table-cell">
                {dateLabel(row.applied)} {row.applied.slice(0, 4)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!visible.length && (
        <p className="p-8 text-center">No matching applications</p>
      )}
    </section>
  );
}
