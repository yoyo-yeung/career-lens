import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  applicationOutcomes,
  distribution,
  filterOutcomes,
  groupLabel,
  groupOutcomes,
  median,
  outcomeMetrics,
  salaryDistributions,
  salaryHistogram,
  submissionsOverTime,
  type AnalyticsFilter,
  type ApplicationOutcome,
  type GroupField,
} from '../domain/analytics';
import type { JobApplication } from '../domain/application';
import {
  skillFrequency,
  uniqueSkills,
  cvSkillMentions,
  isKnownTechnicalSkill,
  matchSkills,
} from '../domain/skills';
import { useWorkspaceSnapshot } from './useWorkspaceSnapshot';
import { repository, storageMessage } from './applicationContext';
import { useNavigation } from '../state/navigation';

const groupFields: { field: GroupField; label: string }[] = [
  { field: 'jobTitle', label: 'Job title' },
  { field: 'experienceLevel', label: 'Experience level' },
  { field: 'applicationSource', label: 'Application source' },
  { field: 'cvVersion', label: 'CV version' },
];
const numberFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
const percent = (numerator: number, denominator: number) =>
  denominator
    ? numberFormat.format((numerator / denominator) * 100) + '%'
    : '—';
function Chart({
  data,
  label,
  x,
}: {
  data: { [key: string]: string | number }[];
  label: string;
  x: string;
}) {
  return (
    <div className="analytics-chart" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={230}>
        <BarChart
          data={data}
          margin={{ top: 8, left: 0, right: 12, bottom: 4 }}
        >
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey={x} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
          <YAxis
            allowDecimals={false}
            tick={{ fill: 'var(--muted)', fontSize: 11 }}
            width={35}
          />
          <Tooltip
            contentStyle={{
              background: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
          />
          <Bar
            dataKey="count"
            name="Applications"
            fill="var(--accent)"
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
function CountRows({
  rows,
  total,
}: {
  rows: { label: string; count: number }[];
  total: number;
}) {
  return rows.length ? (
    <ul className="distribution-list">
      {rows.map((row) => (
        <li key={row.label}>
          <div>
            <span>{row.label}</span>
            <strong>
              {row.count} · {percent(row.count, total)}
            </strong>
          </div>
          <div className="distribution-track" aria-hidden="true">
            <span
              style={{ width: total ? (row.count / total) * 100 + '%' : '0%' }}
            />
          </div>
        </li>
      ))}
    </ul>
  ) : (
    <p>No records in this selection.</p>
  );
}
function OutcomesTable({ rows }: { rows: ApplicationOutcome[] }) {
  const [group, setGroup] = useState<GroupField>('jobTitle');
  const groups = useMemo(() => groupOutcomes(rows, group), [rows, group]);
  return (
    <section className="panel analytics-panel">
      <div className="analytics-section-heading">
        <h2>Application outcomes</h2>
        <label className="workflow-label">
          Group by
          <select
            value={group}
            onChange={(event) => setGroup(event.target.value as GroupField)}
          >
            {groupFields.map((item) => (
              <option value={item.field} key={item.field}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        Each row counts unique submitted applications. Stages can overlap. Small
        groups (fewer than 10) have limited evidence.
      </p>
      {!groups.length ? (
        <p>No submitted applications in this selection.</p>
      ) : (
        <div className="table-scroll">
          <table className="analytics-table">
            <thead>
              <tr>
                <th>
                  {groupFields.find((item) => item.field === group)?.label}
                </th>
                <th>Submitted</th>
                <th>Response</th>
                <th>Meaningful</th>
                <th>Interview</th>
                <th>Rejected</th>
                <th>Offer</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((item) => (
                <tr key={item.label}>
                  <th scope="row">
                    {item.label}
                    {item.submitted < 10 && (
                      <small className="sample-note">Small sample</small>
                    )}
                  </th>
                  <td>{item.submitted}</td>
                  {[
                    item.responses,
                    item.meaningful,
                    item.interviews,
                    item.rejections,
                    item.offers,
                  ].map((value, index) => (
                    <td key={index}>
                      {value}/{item.submitted}
                      <small>{percent(value, item.submitted)}</small>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
function SalaryChart({
  values,
  title,
  unit,
}: {
  values: number[];
  title: string;
  unit: string;
}) {
  const bins = salaryHistogram(values).map((bin) => ({
    label:
      bin.lower === bin.upper
        ? numberFormat.format(bin.lower)
        : numberFormat.format(bin.lower) + '–' + numberFormat.format(bin.upper),
    count: bin.count,
  }));
  return (
    <div className="salary-group">
      <h3>{title}</h3>
      <p>
        {values.length} recorded {values.length === 1 ? 'value' : 'values'}
        {values.length
          ? ' · Median ' + numberFormat.format(median(values)!)
          : ''}{' '}
        ({unit})
      </p>
      {bins.length ? (
        <>
          <Chart
            data={bins}
            x="label"
            label={title + ' distribution for ' + unit}
          />
          <details>
            <summary>Distribution values</summary>
            <ul className="distribution-list">
              {bins.map((bin, index) => (
                <li key={index}>
                  {bin.label} · {bin.count} applications
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        <p>No values with these salary units.</p>
      )}
    </div>
  );
}
function SalaryAnalytics({ records }: { records: JobApplication[] }) {
  const salary = useMemo(() => salaryDistributions(records), [records]);
  const [unit, setUnit] = useState('');
  const group =
    salary.groups.find((item) => item.unit === unit) ?? salary.groups[0];
  return (
    <section className="panel analytics-panel">
      <div className="analytics-section-heading">
        <h2>Salary and expectations</h2>
        {group && (
          <label className="workflow-label">
            Currency and period
            <select
              value={group.unit}
              onChange={(event) => setUnit(event.target.value)}
            >
              {salary.groups.map((item) => (
                <option key={item.unit} value={item.unit}>
                  {item.unit} · {item.advertised.length} advertised,{' '}
                  {item.expected.length} expected
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p>
        Advertised ranges use their midpoint or the single recorded bound.
        Currency and period groups are kept separate.
      </p>
      <p>
        {salary.missingAdvertised} missing advertised salary ·{' '}
        {salary.unknownAdvertisedUnits} advertised values with unknown units ·{' '}
        {salary.missingExpected} missing personal expectation ·{' '}
        {salary.unknownExpectedUnits} expectations with unknown units.
      </p>
      {salary.groups.length > 1 && (
        <div className="table-scroll">
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Currency / period</th>
                <th>Advertised count</th>
                <th>Advertised median</th>
                <th>Expectation count</th>
                <th>Expectation median</th>
              </tr>
            </thead>
            <tbody>
              {salary.groups.map((item) => (
                <tr key={item.unit}>
                  <th scope="row">{item.unit}</th>
                  <td>{item.advertised.length}</td>
                  <td>
                    {item.advertised.length
                      ? numberFormat.format(median(item.advertised)!)
                      : '—'}
                  </td>
                  <td>{item.expected.length}</td>
                  <td>
                    {item.expected.length
                      ? numberFormat.format(median(item.expected)!)
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {group ? (
        <div className="analytics-two">
          <SalaryChart
            values={group.advertised}
            title="Advertised salary"
            unit={group.unit}
          />
          <SalaryChart
            values={group.expected}
            title="Personal expected salary"
            unit={group.unit}
          />
        </div>
      ) : (
        <p>No salary values with known currency and period.</p>
      )}
    </section>
  );
}
function SkillsAnalytics({
  records,
  profile,
}: {
  records: JobApplication[];
  profile: string[];
}) {
  const [title, setTitle] = useState('');
  const [technicalOnly, setTechnicalOnly] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [cv, setCv] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [recordId, setRecordId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const open = useNavigation((state) => state.openApplications);
  const scoped = useMemo(
    () => records.filter((record) => !title || record.jobTitle === title),
    [records, title],
  );
  const skills = useMemo(
    () =>
      skillFrequency(scoped).filter(
        (row) => !technicalOnly || isKnownTechnicalSkill(row.skill),
      ),
    [scoped, technicalOnly],
  );
  const values = draft ?? profile.join(', ');
  const record = records.find((item) => item.id === recordId) ?? records[0];
  const match = record ? matchSkills(record, profile) : undefined;
  async function save(values: string[]) {
    try {
      const skills = uniqueSkills(values);
      if (skills.length > 500 || skills.some((skill) => skill.length > 150))
        throw new Error(
          'Use up to 500 skills, each no longer than 150 characters.',
        );
      await repository.updatePreferences({ personalSkills: skills });
      setDraft(undefined);
      setMessage('Skill profile saved.');
      setError('');
    } catch (error) {
      setError(storageMessage(error));
    }
  }
  async function readFile(file: File) {
    try {
      if (file.size > 1_000_000)
        throw new Error('Choose a text file under 1 MB.');
      const text = await file.text();
      if (text.length > 200000)
        throw new Error(
          'Choose a CV text file with at most 200,000 characters.',
        );
      setCv(text);
      setMentions([]);
      setSelected([]);
      setError('');
    } catch (error) {
      setError(storageMessage(error));
    }
  }
  function findMentions() {
    const found = cvSkillMentions(
      cv,
      records.flatMap((record) => [
        ...record.requiredSkills,
        ...record.desirableSkills,
      ]),
    );
    setMentions(found);
    setSelected([]);
    setCv('');
    setMessage(
      found.length
        ? 'Review the explicit skill mentions and select the ones you can confirm.'
        : 'No recognised skill mentions found. Enter skills manually.',
    );
  }
  return (
    <section className="panel analytics-panel">
      <div className="analytics-section-heading">
        <h2>Skills</h2>
        <label className="workflow-label">
          Skill frequency by job title
          <select
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          >
            <option value="">All job titles</option>
            {[...new Set(records.map((record) => record.jobTitle))]
              .sort()
              .map((title) => (
                <option key={title}>{title}</option>
              ))}
          </select>
        </label>
      </div>
      <p>
        {scoped.length} vacancies ·{' '}
        {
          scoped.filter(
            (record) =>
              record.requiredSkills.length || record.desirableSkills.length,
          ).length
        }{' '}
        with recorded skills. Counts use one occurrence per vacancy and
        requirement type.
      </p>
      <label className="filter-check">
        <input
          type="checkbox"
          checked={technicalOnly}
          onChange={(event) => setTechnicalOnly(event.target.checked)}
        />{' '}
        Show recognised technical skills
      </label>
      {skills.length ? (
        <div className="table-scroll">
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Required</th>
                <th>Desirable</th>
                <th>Vacancies</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((row) => (
                <tr key={row.skill}>
                  <th scope="row">{row.skill}</th>
                  <td>{row.required}</td>
                  <td>{row.desirable}</td>
                  <td>{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No recorded skills in this selection.</p>
      )}
      <div className="analytics-two">
        <div className="skill-profile">
          <h3>Personal skill profile</h3>
          <label className="workflow-label">
            Your confirmed skills (comma-separated)
            <textarea
              rows={4}
              value={values}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <button
            className="primary-button"
            onClick={() => void save(values.split(/[,;\n]/))}
          >
            Save skill profile
          </button>
          <details>
            <summary>Import skill mentions from CV text</summary>
            <p>
              Paste text or upload a plain text CV. CareerLens checks explicit
              technology mentions locally. Confirm the skills you want to add.
              CV text is discarded after extraction.
            </p>
            <label className="workflow-label">
              CV text
              <textarea
                rows={5}
                value={cv}
                onChange={(event) => setCv(event.target.value)}
                maxLength={200000}
              />
            </label>
            <label className="workflow-label">
              Import CV text file
              <input
                type="file"
                accept=".txt,text/plain"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void readFile(file);
                }}
              />
            </label>
            <button
              className="secondary-button"
              disabled={!cv.trim()}
              onClick={findMentions}
            >
              Find skill mentions
            </button>
            {mentions.length > 0 && (
              <div className="skill-mentions">
                {mentions.map((skill) => (
                  <label className="filter-check" key={skill}>
                    <input
                      type="checkbox"
                      checked={selected.includes(skill)}
                      onChange={(event) =>
                        setSelected((previous) =>
                          event.target.checked
                            ? [...previous, skill]
                            : previous.filter((item) => item !== skill),
                        )
                      }
                    />
                    {skill}
                  </label>
                ))}
                <button
                  className="primary-button"
                  disabled={!selected.length}
                  onClick={() => {
                    void save([...values.split(/[,;\n]/), ...selected]);
                    setMentions([]);
                    setSelected([]);
                  }}
                >
                  Add confirmed skills
                </button>
              </div>
            )}
          </details>
          {message && <p role="status">{message}</p>}
          {error && (
            <p role="alert" className="error-message">
              {error}
            </p>
          )}
        </div>
        <div className="skill-profile">
          <h3>Compare with a vacancy</h3>
          {record && match ? (
            <>
              <label className="workflow-label">
                Compare application
                <select
                  value={record.id}
                  onChange={(event) => setRecordId(event.target.value)}
                >
                  {records.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.jobTitle} · {item.company}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                Comparison uses confirmed personal skills and recorded job
                requirements. Missing means absent from the profile.
              </p>
              <dl className="skill-match">
                <dt>Required matches</dt>
                <dd>{match.required.matched.join(', ') || 'None recorded'}</dd>
                <dt>Required skills missing from profile</dt>
                <dd>{match.required.missing.join(', ') || 'None listed'}</dd>
                <dt>Desirable matches</dt>
                <dd>{match.desirable.matched.join(', ') || 'None recorded'}</dd>
                <dt>Desirable skills missing from profile</dt>
                <dd>{match.desirable.missing.join(', ') || 'None listed'}</dd>
              </dl>
              <button
                className="secondary-button"
                onClick={() => open({ id: record.id })}
              >
                View application
              </button>
            </>
          ) : (
            <p>
              Add applications with recorded skills to compare your profile.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
export default function Analytics() {
  const { snapshot, error } = useWorkspaceSnapshot();
  const includeFictional = useNavigation(
    (state) => state.includeFictionalExamples,
  );
  const setIncludeFictional = useNavigation(
    (state) => state.setIncludeFictionalExamples,
  );
  const [criteria, setCriteria] = useState<
    Omit<AnalyticsFilter, 'includeFictional'>
  >({});
  const filter = useMemo(
    () => ({ ...criteria, includeFictional }),
    [criteria, includeFictional],
  );
  const outcomes = useMemo(
    () =>
      applicationOutcomes(
        snapshot?.applications ?? [],
        snapshot?.activities ?? [],
        snapshot?.emailUpdates ?? [],
      ),
    [snapshot],
  );
  const rows = useMemo(
    () => filterOutcomes(outcomes, filter),
    [outcomes, filter],
  );
  const records = useMemo(() => rows.map((row) => row.record), [rows]);
  const metrics = useMemo(() => outcomeMetrics(rows), [rows]);
  const months = useMemo(() => submissionsOverTime(rows), [rows]);
  const options = outcomes
    .filter((row) => filter.includeFictional || !row.record.fictional)
    .map((row) => row.record);
  const rateCards = [
    ['Employer response rate', metrics.responses],
    ['Meaningful response rate', metrics.meaningful],
    ['Interview conversion rate', metrics.interviews],
    ['Rejection rate', metrics.rejections],
    ['Offer rate', metrics.offers],
  ] as const;
  const filters = [
    ['title', 'Job title', 'jobTitle'],
    ['experience', 'Experience level', 'experienceLevel'],
    ['source', 'Application source', 'applicationSource'],
    ['cvVersion', 'CV version', 'cvVersion'],
  ] as const;
  return (
    <>
      <div className="page-heading">
        <h1>Analytics</h1>
        <p>
          Understand your application volume, responses and job preferences.
        </p>
      </div>
      <section className="panel analytics-panel">
        <div className="analytics-section-heading">
          <h2>Analytics filters</h2>
          <button
            className="secondary-button"
            onClick={() => {
              setCriteria({});
              setIncludeFictional(false);
            }}
          >
            Reset filters
          </button>
        </div>
        <div className="analytics-filters">
          <label className="workflow-label">
            Submitted from
            <input
              type="date"
              value={filter.from ?? ''}
              onChange={(event) =>
                setCriteria((previous) => ({
                  ...previous,
                  from: event.target.value,
                }))
              }
            />
          </label>
          <label className="workflow-label">
            Submitted to
            <input
              type="date"
              value={filter.to ?? ''}
              onChange={(event) =>
                setCriteria((previous) => ({
                  ...previous,
                  to: event.target.value,
                }))
              }
            />
          </label>
          {filters.map(([key, label, field]) => (
            <label className="workflow-label" key={key}>
              {label}
              <select
                value={filter[key] ?? ''}
                onChange={(event) =>
                  setCriteria((previous) => ({
                    ...previous,
                    [key]: event.target.value,
                  }))
                }
              >
                <option value="">All</option>
                {[
                  ...new Set(
                    options.map((record) => groupLabel(record[field])),
                  ),
                ]
                  .sort()
                  .map((value) => (
                    <option key={value}>{value}</option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        {filter.from && filter.to && filter.from > filter.to && (
          <p role="alert" className="error-message">
            The end date must be on or after the start date.
          </p>
        )}
        <label className="filter-check">
          <input
            type="checkbox"
            checked={filter.includeFictional}
            onChange={(event) => setIncludeFictional(event.target.checked)}
          />{' '}
          Include fictional examples
        </label>
      </section>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {!snapshot && !error && <p role="status">Loading analytics…</p>}
      {snapshot && (
        <>
          <div className="analytics-cohort">
            <strong>
              {records.length} vacancies · {metrics.submitted} submitted
            </strong>
            <p>
              {metrics.undated} submitted without a known date in this
              selection. Date filters exclude unknown dates.{' '}
              {metrics.submitted < 10
                ? 'Small sample: rates are descriptive and may change substantially with more applications.'
                : ''}
            </p>
          </div>
          <div className="analytics-metrics">
            <div className="metric-card">
              <span>Total submitted applications</span>
              <strong>{metrics.submitted}</strong>
              <small>{records.length} tracked vacancies</small>
            </div>
            {rateCards.map(([label, value]) => (
              <div className="metric-card" key={label}>
                <span>{label}</span>
                <strong>{percent(value, metrics.submitted)}</strong>
                <small>
                  {value} of {metrics.submitted} submitted
                </small>
              </div>
            ))}
            <div className="metric-card">
              <span>Time to first meaningful response</span>
              <strong>
                {metrics.medianDays === undefined
                  ? '—'
                  : numberFormat.format(metrics.medianDays) + ' days'}
              </strong>
              <small>Median · {metrics.durationCount} timed responses</small>
            </div>
          </div>
          <section className="panel analytics-panel">
            <h2>Applications submitted over time</h2>
            <p>
              Monthly totals using explicit application dates or recorded
              Applied events.
            </p>
            {months.length ? (
              <>
                <Chart
                  data={months}
                  x="month"
                  label="Monthly submitted applications"
                />
                <details>
                  <summary>Monthly totals</summary>
                  <ul className="distribution-list">
                    {months.map((item) => (
                      <li key={item.month}>
                        {item.month} · {item.count}
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            ) : (
              <p>No dated submissions in this selection.</p>
            )}
          </section>
          <OutcomesTable rows={rows} />
          <SalaryAnalytics records={records} />
          <div className="analytics-three">
            {(
              [
                ['location', 'Locations'],
                ['workingArrangement', 'Working arrangements'],
                ['employmentType', 'Employment types'],
                ['status', 'Current status'],
              ] as const
            ).map(([field, label]) => (
              <section className="panel analytics-panel" key={field}>
                <h2>{label}</h2>
                <p>{records.length} vacancies</p>
                <CountRows
                  rows={distribution(records, field)}
                  total={records.length}
                />
              </section>
            ))}
          </div>
          <SkillsAnalytics
            records={records}
            profile={snapshot.preferences.personalSkills}
          />
          <section className="panel analytics-panel">
            <h2>How metrics are calculated</h2>
            <p>
              Response rates use unique submitted applications as the
              denominator. Meaningful responses include review, recruiter
              contact, assessments, interviews and decisions, excluding simple
              acknowledgements. Interview and offer milestones are retained when
              status later changes. Time is calculated only for dated
              submissions and dated meaningful response evidence. Manual
              activity dates are recording dates. These figures describe
              recorded outcomes and are not predictions.
            </p>
          </section>
        </>
      )}
    </>
  );
}
