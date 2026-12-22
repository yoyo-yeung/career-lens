import { expect, test } from "vitest";
import { applicationSchema } from "../../domain/application";
import { summarize } from "./summary";
test("includes both endpoints in UTC and excludes dates outside the week", () => {
  const records = ["01", "02", "08", "09"].map((day) =>
    applicationSchema.parse({
      id: day,
      company: "Example",
      role: "Designer",
      stage: "Interview",
      source: "manual",
      applied: "2026-06-" + day,
    }),
  );
  const result = summarize(records, "2026-06-08", 1);
  expect(result.rows.map((row) => row.id)).toEqual(["02", "08"]);
  expect(result.activity).toEqual([{ label: "2 Jun", count: 2 }]);
  expect(result.breakdown).toContainEqual({ stage: "Interview", count: 2 });
  expect(
    applicationSchema.safeParse({ ...records[0], applied: "2026-02-30" })
      .success,
  ).toBe(false);
});
