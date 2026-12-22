import {
  BriefcaseBusiness,
  MessagesSquare,
  Trophy,
  CircleX,
} from "lucide-react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { summarize } from "./summary";
const icons = [BriefcaseBusiness, MessagesSquare, Trophy, CircleX];
const titles = ["Total applications", "Interviews", "Offers", "Rejections"];
export function Overview({
  summary,
}: {
  summary: ReturnType<typeof summarize>;
}) {
  const { rows, activity, breakdown } = summary;
  const segments = breakdown
    .map(({ stage, count }, i) => {
      const start =
        (breakdown.slice(0, i).reduce((sum, item) => sum + item.count, 0) *
          360) /
        rows.length;
      const angle = start + (count / rows.length) * 360;
      return count
        ? "var(--" +
            stage +
            ") " +
            start +
            "deg " +
            (angle - 1.6) +
            "deg, white " +
            (angle - 1.6) +
            "deg " +
            angle +
            "deg"
        : null;
    })
    .filter(Boolean);
  return (
    <>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
        {icons.map((Icon, i) => (
          <div
            key={titles[i]}
            className="card metric"
            style={{ color: "var(--" + breakdown[i]?.stage + ")" }}
          >
            <span className="icon">
              <Icon size={21} />
            </span>
            <div>
              <p>{titles[i]}</p>
              <strong>{i === 0 ? rows.length : breakdown[i]?.count}</strong>
            </div>
          </div>
        ))}
      </section>
      <section className="grid gap-5 lg:grid-cols-[1.65fr_1fr]">
        <div className="card p-5 sm:p-6 min-w-0">
          <h2>Application activity</h2>
          <div className="h-52 mt-6 text-xs">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activity}
                margin={{ top: 6, right: 0, bottom: 0, left: 0 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="#e5e9f2"
                  strokeDasharray="4 4"
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  stroke="#69758b"
                  minTickGap={12}
                />
                <YAxis
                  width={26}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                  stroke="#69758b"
                />
                <Tooltip
                  cursor={{ fill: "#f4f6fd" }}
                  labelFormatter={(value) => "Week of " + value}
                />
                <Bar
                  dataKey="count"
                  name="Applications"
                  fill="var(--Applied)"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-5 sm:p-6">
          <h2>Application status</h2>
          <div className="flex items-center justify-around gap-5 flex-wrap min-h-52 mt-5">
            <div
              className="ringchart"
              style={{
                background: "conic-gradient(" + segments.join(",") + ")",
              }}
              aria-hidden
            >
              <div>
                <strong>{rows.length}</strong>
                <p>Total</p>
              </div>
            </div>
            <ul className="grid gap-4 min-w-32 max-sm:grid-cols-2 max-sm:w-full">
              {breakdown.map(({ stage, count }) => (
                <li className="flex items-center gap-2" key={stage}>
                  <span
                    className="dot"
                    style={{ background: "var(--" + stage + ")" }}
                  />
                  {stage}
                  <b className="ml-auto">{count}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}
