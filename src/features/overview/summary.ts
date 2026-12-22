import { stages, type Application } from "../../domain/application";
export const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
export function summarize(records: Application[], end: string, weeks: number) {
  const weekMs = 7 * 86400000;
  const until = Date.parse(end) + weekMs / 7;
  const start = until - weeks * weekMs;
  const activity = Array.from({ length: weeks }, (_, i) => ({
    label: dateLabel(new Date(start + i * weekMs).toISOString()),
    count: 0,
  }));
  const rows = records.filter((row) => {
    const bucket =
      activity[Math.floor((Date.parse(row.applied) - start) / weekMs)];
    if (!bucket) return false;
    bucket.count++;
    return true;
  });
  const breakdown = stages.map((stage) => ({
    stage,
    count: rows.filter((row) => row.stage === stage).length,
  }));
  return { rows, activity, breakdown };
}
