import type { JobApplication } from "../../domain/application";
export const choices = {
  company: "Company",
  status: "Status",
  location: "Location",
  arrangement: "Working arrangement",
  source: "Source",
};
export type Filters = Partial<
  Record<keyof typeof choices | "from" | "to" | "search", string>
>;
export type SortKey =
  | "company"
  | "role"
  | "status"
  | "applied"
  | "location"
  | "followUp"
  | "updatedAt";
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function selectJobs(
  rows: JobApplication[],
  filters: Filters,
  key: SortKey,
  descending: boolean,
) {
  const needle = filters.search?.trim().toLowerCase();
  return rows
    .filter((j) => {
      if (
        needle &&
        ![
          j.company,
          j.role,
          j.location,
          j.reference,
          j.notes,
          j.cvVersion,
          j.source,
          ...j.tags,
          ...j.requiredSkills,
          ...j.desirableSkills,
        ].some((v) => v?.toLowerCase().includes(needle))
      )
        return false;
      if (filters.from && (!j.applied || j.applied < filters.from))
        return false;
      if (filters.to && (!j.applied || j.applied > filters.to)) return false;
      return (Object.keys(choices) as (keyof typeof choices)[]).every(
        (k) => !filters[k] || filters[k] === j[k],
      );
    })
    .sort((a, b) => {
      const x = a[key],
        y = b[key];
      if (!x || !y) return Number(!x) - Number(!y);
      const comparison =
        key === "updatedAt"
          ? Date.parse(x) - Date.parse(y)
          : collator.compare(x, y);
      return (descending ? -1 : 1) * comparison;
    });
}
export function localDate() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
