import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  BriefcaseBusiness,
  CalendarClock,
  Download,
  GraduationCap,
  MapPin,
  MessagesSquare,
  Trophy,
  Users,
  ArrowUpRight,
} from "lucide-react";
import type { Snapshot, Changes } from "../../domain/application";
import {
  cleanProfile,
  emptyProfile,
  findSkills,
  normalizeSkills,
  analyzeSkills,
  buildSkillIndex,
  type SkillProfile,
  type SkillRow,
} from "../../domain/skills";
import {
  analyze,
  buildReport,
  buildFacts,
  filterFacts,
  categories,
  UNKNOWN,
  type Category,
  type AnalyticsFilters,
  type Rate,
  type metrics,
} from "./metrics";
import { reportCsv, downloadReport } from "./report";
import "./analytics.css";
type Report = ReturnType<typeof analyze>;
type Props = {
  data: Snapshot;
  today: string;
  demo: boolean;
  commit: (plan: (current: Snapshot) => Changes) => Promise<void>;
};
const numberFormat = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 1,
});
const num = (v: number | null) => (v === null ? "—" : numberFormat.format(v));
const pct = (rate: Rate) =>
  rate.percent === null ? "—" : num(rate.percent) + "%";
const ratio = (rate: Rate) => rate.count + " / " + rate.denominator;
const chartColors = ["#4266e8", "#0d9a86", "#ab72e9", "#d46b54"];
const chartTooltip = {
  contentStyle: {
    background: "var(--paper)",
    color: "var(--ink)",
    border: "1px solid var(--line)",
    borderRadius: 8,
  },
  labelStyle: { color: "var(--ink)" },
};
function Chart({
  rows,
  series,
  label,
  horizontal = false,
  percent = false,
}: {
  rows: object[];
  series: { key: string; name: string; color?: string }[];
  label: string;
  horizontal?: boolean;
  percent?: boolean;
}) {
  if (!rows.length)
    return <p className="analytics-empty">No matching data to chart.</p>;
  return (
    <div
      className="analytics-chart"
      aria-label={label}
      style={{
        height: horizontal ? Math.max(220, rows.length * 38 + 45) : 240,
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={rows}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
          accessibilityLayer
        >
          <CartesianGrid
            stroke="var(--line)"
            strokeDasharray="4 4"
            vertical={horizontal}
            horizontal={!horizontal}
          />
          <XAxis
            type={horizontal ? "number" : "category"}
            dataKey={horizontal ? undefined : "name"}
            stroke="var(--soft)"
            tick={{ fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            domain={horizontal && percent ? [0, 100] : undefined}
            allowDecimals={percent || !horizontal}
            minTickGap={10}
          />
          <YAxis
            type={horizontal ? "category" : "number"}
            dataKey={horizontal ? "name" : undefined}
            stroke="var(--soft)"
            tick={{ fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={horizontal ? 116 : 40}
            allowDecimals={percent || horizontal}
            domain={!horizontal && percent ? [0, 100] : undefined}
          />
          <Tooltip {...chartTooltip} cursor={{ fill: "var(--wash)" }} />
          {series.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 12, color: "var(--ink)" }} />
          )}
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              fill={s.color ?? chartColors[i % chartColors.length]}
              radius={horizontal ? [0, 5, 5, 0] : [5, 5, 0, 0]}
              maxBarSize={36}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
function DataTable({
  caption,
  headers,
  rows,
}: {
  caption: string;
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="analytics-table">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) =>
                j === 0 ? (
                  <th scope="row" key={j}>
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="analytics-empty">No matching records.</p>}
    </div>
  );
}
function MetricCards({ m }: { m: ReturnType<typeof metrics> }) {
  const cards = [
    {
      label: "Total saved vacancies",
      value: num(m.vacancies),
      detail: m.saved + " without submission evidence",
      icon: BriefcaseBusiness,
    },
    {
      label: "Submitted applications",
      value: num(m.submitted),
      detail: m.undated + " without a submission date",
      icon: ArrowUpRight,
    },
    {
      label: "Pending applications",
      value: num(m.pending),
      detail: m.pending + " / " + m.submitted + " submitted · unresolved",
      icon: CalendarClock,
    },
    {
      label: "Employer response rate",
      value: pct(m.response),
      detail:
        ratio(m.response) + " submitted · " + m.acknowledged + " acknowledged",
      icon: MessagesSquare,
    },
    {
      label: "Interview conversion",
      value: pct(m.interview),
      detail: ratio(m.interview) + " submitted",
      icon: Users,
    },
    {
      label: "Rejection rate",
      value: pct(m.rejection),
      detail: ratio(m.rejection) + " submitted",
      icon: Activity,
    },
    {
      label: "Offer rate",
      value: pct(m.offer),
      detail: ratio(m.offer) + " submitted",
      icon: Trophy,
    },
    {
      label: "First meaningful response",
      value:
        m.firstResponse.days === null ? "—" : num(m.firstResponse.days) + "d",
      detail: "Median · " + m.firstResponse.count + " dated records",
      icon: CalendarClock,
    },
    {
      label: "Time to interview",
      value:
        m.firstInterview.days === null ? "—" : num(m.firstInterview.days) + "d",
      detail: "Median · " + m.firstInterview.count + " dated records",
      icon: CalendarClock,
    },
    {
      label: "Follow-ups due",
      value: num(m.followUps),
      detail:
        m.followUps + " / " + m.vacancies + " vacancies · due today or overdue",
      icon: CalendarClock,
    },
  ];
  return (
    <div className="analytics-metrics">
      {cards.map(({ label, value, detail, icon: Icon }) => (
        <article className="analytics-card metric-box" key={label}>
          <div className="metric-label">
            <span className="metric-icon">
              <Icon size={17} />
            </span>
            <h3>{label}</h3>
          </div>
          <strong>{value}</strong>
          <small>{detail}</small>
        </article>
      ))}
    </div>
  );
}
function Performance({ report }: { report: Report }) {
  const [category, setCategory] = useState<
    "role" | "company" | "source" | "experienceLevel" | "cvVersion"
  >("role");
  const rows = report.outcomes.find((o) => o.category === category)?.rows ?? [];
  const outcomeRows = rows.map((r) => ({
    name: r.name,
    response: r.response.percent,
    interview: r.interview.percent,
    rejection: r.rejection.percent,
    offer: r.offer.percent,
  }));
  const { metrics: m } = report;
  return (
    <>
      <MetricCards m={m} />
      <section className="analytics-grid">
        <article className="analytics-card">
          <h2>Applications submitted over time</h2>
          <p>
            Calendar period counts from dated submissions ·{" "}
            {m.submitted - m.undated} dated
          </p>
          <Chart
            label="Submissions over time"
            rows={report.months.map((r) => ({ name: r.month, count: r.count }))}
            series={[{ key: "count", name: "Submitted" }]}
          />
          <details>
            <summary>View data table</summary>
            <DataTable
              caption="Submissions over time"
              headers={["Period", "Submitted"]}
              rows={report.months.map((r) => [r.month, r.count])}
            />
          </details>
        </article>
        <article className="analytics-card">
          <h2>Recorded milestones</h2>
          <p>
            Unique submitted applications reaching each milestone. Counts can
            overlap.
          </p>
          <Chart
            label="Recorded milestones"
            horizontal
            rows={[
              { name: "Submitted", count: m.submitted },
              { name: "Acknowledged", count: m.acknowledged },
              { name: "Meaningful response", count: m.response.count },
              { name: "Interview", count: m.interview.count },
              { name: "Offer", count: m.offer.count },
              { name: "Rejected", count: m.rejection.count },
            ]}
            series={[{ key: "count", name: "Applications" }]}
          />
          <details>
            <summary>View data table</summary>
            <DataTable
              caption="Recorded milestones"
              headers={["Milestone", "Applications", "Submitted denominator"]}
              rows={[
                ["Acknowledged", m.acknowledged, m.submitted],
                ["Meaningful response", m.response.count, m.submitted],
                ["Interview", m.interview.count, m.submitted],
                ["Offer", m.offer.count, m.submitted],
                ["Rejected", m.rejection.count, m.submitted],
              ]}
            />
          </details>
        </article>
      </section>
      <article className="analytics-card">
        <div className="analytics-header">
          <div>
            <h2>Outcomes by {categories[category].toLowerCase()}</h2>
            <p>
              Rates use submitted applications within each category. Chart shows
              the 10 largest groups.
            </p>
          </div>
          <label>
            Group outcomes by
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
            >
              {report.outcomes.map((o) => (
                <option key={o.category} value={o.category}>
                  {categories[o.category]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Chart
          label="Outcome conversion rates by category"
          rows={outcomeRows.slice(0, 10)}
          series={[
            { key: "response", name: "Response %" },
            { key: "interview", name: "Interview %" },
            { key: "offer", name: "Offer %" },
            { key: "rejection", name: "Rejection %" },
          ]}
          horizontal
          percent
        />
        <DataTable
          caption={"Outcomes by " + categories[category]}
          headers={[
            categories[category],
            "Vacancies",
            "Submitted",
            "Pending",
            "Response",
            "Interview",
            "Rejection",
            "Offer",
          ]}
          rows={rows.map((r) => [
            r.name,
            r.vacancies,
            r.submitted,
            r.pending,
            ...[r.response, r.interview, r.rejection, r.offer].map(
              (v) => pct(v) + " (" + ratio(v) + ")",
            ),
          ])}
        />
      </article>
      <article className="analytics-card">
        <h2>Applications requiring follow-up</h2>
        <p>{m.followUps} due today or overdue, excluding resolved statuses.</p>
        <DataTable
          caption="Due follow-ups"
          headers={["Company", "Job title", "Current status", "Follow-up date"]}
          rows={report.followUps.map((j) => [
            j.company,
            j.role,
            j.status,
            j.followUp ?? "—",
          ])}
        />
      </article>
      <article className="analytics-card methodology">
        <h2>How metrics are calculated</h2>
        <details open>
          <summary>Definitions and denominators</summary>
          <dl>
            <dt>Total saved vacancies</dt>
            <dd>
              Unique application records in the selected cohort, including
              submitted and unsubmitted vacancies.
            </dd>
            <dt>Submitted and pending</dt>
            <dd>
              Explicit application date or recorded Applied status. Pending
              means submitted with a current status other than Accepted,
              Rejected or Withdrawn.
            </dd>
            <dt>Employer response</dt>
            <dd>
              Submitted applications reaching Recruiter contacted, Assessment,
              Interview, Offer, Accepted or Rejected. Acknowledged and Under
              review are excluded from meaningful responses.
            </dd>
            <dt>Interview, rejection and offer rates</dt>
            <dd>
              Each counts unique submitted applications with recorded Interview,
              Rejected, or Offer/Accepted evidence respectively. A previously
              interviewed rejection remains in both counts. All use submitted
              applications as denominator.
            </dd>
            <dt>Response and interview time</dt>
            <dd>
              Median calendar days from recorded submission to the first dated
              qualifying status transition. Unknown dates and pre-submission
              events are excluded. Recorded timestamps may differ from the
              actual event time.
            </dd>
            <dt>Filters and current data</dt>
            <dd>
              Dates select the submission cohort (creation date for unsubmitted
              records). Rates use available history through today, including
              later outcomes. Current categories and status are used.
            </dd>
          </dl>
        </details>
      </article>
    </>
  );
}
function Distribution({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { name: string; count: number }[];
  total: number;
}) {
  return (
    <article className="analytics-card">
      <h2>{title}</h2>
      <p>{total} filtered vacancies · unknowns included</p>
      <Chart
        rows={rows.slice(0, 10)}
        label={title}
        series={[{ key: "count", name: "Vacancies" }]}
        horizontal
      />
      <details>
        <summary>View distribution table</summary>
        <DataTable
          caption={title}
          headers={["Category", "Vacancies", "Share"]}
          rows={rows.map((r) => [
            r.name,
            r.count,
            total ? num((r.count / total) * 100) + "%" : "—",
          ])}
        />
      </details>
    </article>
  );
}
function Market({ report }: { report: Report }) {
  const [chosen, setChosen] = useState("");
  const salary =
    report.salary.groups.find((g) => g.name === chosen) ??
    report.salary.groups[0];
  return (
    <>
      <article className="analytics-card">
        <div className="analytics-header">
          <div>
            <h2>Advertised salary distribution</h2>
            <p>
              {report.salary.ranges.length} with at least one advertised bound ·{" "}
              {report.salary.unknown} unknown · {report.salary.unclassified}{" "}
              lack currency or period
            </p>
          </div>
          <label>
            Currency and period
            <select
              value={salary?.name ?? ""}
              onChange={(e) => setChosen(e.target.value)}
              disabled={!salary}
            >
              {!salary && <option value="">No comparable salaries</option>}
              {report.salary.groups.map((g) => (
                <option key={g.name}>{g.name}</option>
              ))}
            </select>
          </label>
        </div>
        {salary ? (
          <>
            <div className="salary-stats">
              <div>
                <small>Lowest minimum</small>
                <strong>{num(salary.lowest)}</strong>
              </div>
              <div>
                <small>Highest maximum</small>
                <strong>{num(salary.highest)}</strong>
              </div>
              <div>
                <small>Median midpoint</small>
                <strong>{num(salary.median)}</strong>
              </div>
              <div>
                <small>Complete ranges</small>
                <strong>
                  {salary.complete} / {salary.count}
                </strong>
              </div>
            </div>
            <p>
              Histogram of complete-range midpoints in {salary.name}; one-sided
              bounds appear in the range table.
            </p>
            <Chart
              label="Salary midpoint distribution"
              rows={salary.bins.map((b) => ({
                name: num(b.from) + "–" + num(b.to),
                count: b.count,
              }))}
              series={[{ key: "count", name: "Vacancies", color: "#0d9a86" }]}
            />
            <details>
              <summary>View histogram table</summary>
              <DataTable
                caption={"Midpoints · " + salary.name}
                headers={["Range", "Vacancies"]}
                rows={salary.bins.map((b) => [
                  num(b.from) + "–" + num(b.to),
                  b.count,
                ])}
              />
            </details>
          </>
        ) : (
          <p className="analytics-empty">
            No comparable advertised salary data.
          </p>
        )}
        <DataTable
          caption="Salary groups (no currency or period conversion)"
          headers={[
            "Currency / period",
            "Known bounds",
            "Complete ranges",
            "Lowest min",
            "Highest max",
            "Median midpoint",
          ]}
          rows={report.salary.groups.map((g) => [
            g.name,
            g.count,
            g.complete,
            num(g.lowest),
            num(g.highest),
            num(g.median),
          ])}
        />
        <details>
          <summary>
            View advertised salary ranges ({report.salary.ranges.length})
          </summary>
          <DataTable
            caption="Per-vacancy advertised bounds"
            headers={[
              "Company",
              "Job title",
              "Currency",
              "Period",
              "Minimum",
              "Maximum",
            ]}
            rows={report.salary.ranges.map((r) => [
              r.company,
              r.role,
              r.currency ?? "Unknown",
              r.period ?? "Unknown",
              num(r.min ?? null),
              num(r.max ?? null),
            ])}
          />
        </details>
      </article>
      <section className="analytics-grid">
        <Distribution
          title="Location distribution"
          rows={report.locations}
          total={report.metrics.vacancies}
        />
        <Distribution
          title="Working arrangement"
          rows={report.arrangements}
          total={report.metrics.vacancies}
        />
        <Distribution
          title="Employment type"
          rows={report.employment}
          total={report.metrics.vacancies}
        />
      </section>
    </>
  );
}
function ProfileEditor({
  profile,
  commit,
}: {
  profile: SkillProfile;
  commit: Props["commit"];
}) {
  const [confirmed, setConfirmed] = useState(profile.confirmed.join("\n"));
  const [candidates, setCandidates] = useState(profile.unconfirmed);
  const [cv, setCv] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmedList = () =>
    normalizeSkills(
      confirmed
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    );
  function scan(text: string) {
    if (text.length > 250000) {
      setError("CV text is too long. Paste a relevant excerpt.");
      return;
    }
    const found = findSkills(text);
    const next = cleanProfile({
      confirmed: confirmedList(),
      unconfirmed: [...candidates, ...found],
    });
    setCandidates(next.unconfirmed);
    setCv("");
    setStatus(
      found.length +
        " recognised skill mentions found. Confirm only skills you choose.",
    );
    setError("");
  }
  async function save() {
    setBusy(true);
    setStatus("");
    setError("");
    try {
      const next = cleanProfile({
        confirmed: confirmedList(),
        unconfirmed: candidates,
      });
      await commit((current) => ({
        portable: {
          ...current.portable,
          emailMatches: current.portable?.emailMatches ?? [],
          skillProfile: next,
        },
      }));
      setConfirmed(next.confirmed.join("\n"));
      setCandidates(next.unconfirmed);
      setStatus("Skill profile saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save profile.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="analytics-card">
      <h2>My skill profile</h2>
      <p>
        Confirmed means you have chosen to list a skill. A CV keyword is an
        unconfirmed mention until you review it.
      </p>
      <label>
        Confirmed skills (one per line or comma separated)
        <textarea
          rows={5}
          value={confirmed}
          onChange={(e) => setConfirmed(e.target.value)}
          placeholder="JavaScript, SQL, Git"
        />
      </label>
      <details>
        <summary>Import CV text (optional)</summary>
        <label>
          Paste CV text
          <textarea
            rows={5}
            value={cv}
            onChange={(e) => setCv(e.target.value)}
            placeholder="Paste relevant plain-text CV content"
          />
        </label>
        <label>
          Choose plain-text CV file
          <input
            type="file"
            accept=".txt,text/plain"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 250000) {
                setError("CV text exceeds 250 KB. Paste a relevant excerpt.");
                return;
              }
              void file
                .text()
                .then((text) => setCv(text))
                .catch(() => setError("Unable to read the text file."));
            }}
          />
        </label>
        <button disabled={!cv.trim()} onClick={() => scan(cv)}>
          Scan for skill mentions
        </button>
        <p>
          CV text is processed locally and discarded after scanning. Only
          selected skill labels are stored.
        </p>
      </details>
      {!!candidates.length && (
        <>
          <h3>Unconfirmed mentions</h3>
          <div className="skill-candidates">
            {candidates.map((s) => (
              <div key={s}>
                <span>{s}</span>
                <button
                  onClick={() => {
                    setConfirmed(
                      normalizeSkills([...confirmedList(), s]).join("\n"),
                    );
                    setCandidates((old) => old.filter((x) => x !== s));
                  }}
                  aria-label={"Confirm " + s}
                >
                  Confirm
                </button>
                <button
                  onClick={() =>
                    setCandidates((old) => old.filter((x) => x !== s))
                  }
                  aria-label={"Remove " + s}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <button className="primary" disabled={busy} onClick={() => void save()}>
        Save skill profile
      </button>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}
function Skills({
  rows,
  profile,
  report,
  commit,
}: {
  rows: SkillRow[];
  profile: SkillProfile;
  report: Report;
  commit: Props["commit"];
}) {
  const [show, setShow] = useState<"all" | "required" | "gap" | "confirmed">(
    "all",
  );
  const requested = rows.filter((r) => r.required > 0 || r.desirable > 0);
  const confirmedCount = requested.filter(
    (r) => r.profile === "Confirmed",
  ).length;
  const unconfirmedCount = requested.filter(
    (r) => r.profile === "Unconfirmed",
  ).length;
  const missingCount = requested.filter((r) => r.profile === "Missing").length;
  const visible = rows.filter(
    (r) =>
      show === "all" ||
      (show === "required" && r.required > 0) ||
      (show === "gap" && r.required > 0 && r.profile !== "Confirmed") ||
      (show === "confirmed" && r.profile === "Confirmed"),
  );
  return (
    <>
      <div className="analytics-grid">
        <ProfileEditor profile={profile} commit={commit} />
        <article className="analytics-card">
          <h2>Frequently requested skills</h2>
          <p>
            {report.jobs.length} filtered vacancies · {rows.length} distinct
            listed skills or recognised mentions
          </p>
          <Chart
            label="Most requested skills"
            rows={rows.slice(0, 10)}
            horizontal
            series={[
              { key: "required", name: "Required" },
              { key: "desirable", name: "Desirable" },
              { key: "mentioned", name: "Unspecified mention" },
            ]}
          />
          <details>
            <summary>View frequency table</summary>
            <DataTable
              caption="Top skill mentions"
              headers={[
                "Skill",
                "Required",
                "Desirable",
                "Unspecified",
                "Unique vacancies",
              ]}
              rows={rows
                .slice(0, 10)
                .map((r) => [
                  r.name,
                  r.required,
                  r.desirable,
                  r.mentioned,
                  r.total,
                ])}
            />
          </details>
        </article>
      </div>
      <article className="analytics-card">
        <div className="analytics-header">
          <div>
            <h2>Skill matches and gaps</h2>
            <p>
              Compare the saved profile against requirements. Choose a job title
              in the dashboard filters to focus on a target role.
            </p>
          </div>
          <label>
            Skill table view
            <select
              value={show}
              onChange={(e) => setShow(e.target.value as typeof show)}
            >
              <option value="all">All skills</option>
              <option value="required">Required skills</option>
              <option value="gap">Missing or unconfirmed required</option>
              <option value="confirmed">Confirmed matches</option>
            </select>
          </label>
        </div>
        <div className="salary-stats">
          <div>
            <small>Confirmed requested skills</small>
            <strong>{confirmedCount}</strong>
          </div>
          <div>
            <small>Unconfirmed requested skills</small>
            <strong>{unconfirmedCount}</strong>
          </div>
          <div>
            <small>Missing requested skills</small>
            <strong>{missingCount}</strong>
          </div>
          <div>
            <small>Distinct requested skills</small>
            <strong>{requested.length}</strong>
          </div>
        </div>
        <DataTable
          caption="Filtered skill requirements"
          headers={[
            "Skill",
            "Required",
            "Desirable",
            "Unspecified",
            "Vacancies mentioning",
            "Profile",
          ]}
          rows={visible.map((r) => [
            r.name,
            r.required,
            r.desirable,
            r.mentioned,
            r.total,
            r.profile,
          ])}
        />
        <p>
          Mentions are counted once per vacancy. Required and desirable counts
          may overlap. A keyword match or your confirmation is not a competency
          assessment.
        </p>
      </article>
    </>
  );
}
export function AnalyticsDashboard({ data, today, demo, commit }: Props) {
  const [filters, setFilters] = useState<AnalyticsFilters>({});
  const [tab, setTab] = useState<"applications" | "market" | "skills">(
    "applications",
  );
  const facts = useMemo(() => buildFacts(data, today), [data, today]);
  const selectedFacts = useMemo(
    () => filterFacts(facts, filters),
    [facts, filters],
  );
  const report = useMemo(() => buildReport(selectedFacts), [selectedFacts]);
  const profile = data.portable?.skillProfile ?? emptyProfile;
  const skillIndex = useMemo(
    () => buildSkillIndex(facts.map((f) => f.job)),
    [facts],
  );
  const skillRows = useMemo(
    () => analyzeSkills(report.jobs, profile, skillIndex),
    [report.jobs, profile, skillIndex],
  );
  const options = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(categories) as Category[]).map((k) => [
          k,
          [...new Set(facts.map((f) => f.job[k] ?? UNKNOWN))].sort((a, b) =>
            a.localeCompare(b),
          ),
        ]),
      ),
    [facts],
  );
  return (
    <section className="analytics">
      <div className="analytics-header analytics-title">
        <div>
          <p className="analytics-eyebrow">Job search insights</p>
          <h1>Application analytics</h1>
          <p>
            {demo
              ? "Fictional demo workspace"
              : "Your stored applications and recorded history"}
          </p>
        </div>
        <button
          className="primary"
          onClick={() => downloadReport(reportCsv(report, skillRows, filters))}
        >
          <Download size={18} />
          Export analytics CSV
        </button>
      </div>
      {demo && (
        <p className="notice">
          Fictional demo data. Metrics reflect the separate editable demo
          workspace.
        </p>
      )}
      <article className="analytics-card analytics-filters">
        <div className="analytics-header">
          <h2>Filter analytics</h2>
          <div className="filter-count">
            <span>
              {report.jobs.length} of {facts.length} vacancies
            </span>
            <button onClick={() => setFilters({})}>Clear filters</button>
          </div>
        </div>
        <div className="analytics-filter-grid">
          <label>
            From date
            <input
              type="date"
              value={filters.from ?? ""}
              onChange={(e) =>
                setFilters((f) => ({ ...f, from: e.target.value }))
              }
            />
          </label>
          <label>
            To date
            <input
              type="date"
              value={filters.to ?? ""}
              onChange={(e) =>
                setFilters((f) => ({ ...f, to: e.target.value }))
              }
            />
          </label>
          {(Object.keys(categories) as Category[]).map((key) => (
            <label key={key}>
              {categories[key]}
              <select
                aria-label={"Analytics " + categories[key]}
                value={filters[key] ?? ""}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, [key]: e.target.value }))
                }
              >
                <option value="">All</option>
                {options[key]?.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <small>
          Date range selects submission date, or creation date for unsubmitted
          vacancies. Later recorded outcomes remain included.
        </small>
      </article>
      <nav className="analytics-tabs" aria-label="Analytics views">
        {(
          [
            {
              key: "applications",
              label: "Application performance",
              icon: Activity,
            },
            { key: "market", label: "Salary & location", icon: MapPin },
            { key: "skills", label: "Skill analysis", icon: GraduationCap },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </nav>
      {report.jobs.length === 0 && (
        <div className="analytics-card analytics-empty">
          No applications match this cohort.{" "}
          {facts.length
            ? "Adjust or clear the filters."
            : "Add a vacancy to start building analytics."}
        </div>
      )}
      {tab === "applications" ? (
        <Performance report={report} />
      ) : tab === "market" ? (
        <Market report={report} />
      ) : (
        <Skills
          rows={skillRows}
          profile={profile}
          report={report}
          commit={commit}
        />
      )}
    </section>
  );
}
