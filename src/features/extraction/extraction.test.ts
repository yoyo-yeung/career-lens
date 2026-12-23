import { test, expect, vi } from "vitest";
import {
  JobExtractionService,
  retrieveAdvertisement,
} from "../../domain/job-extraction";
import { extractionDataset } from "./dataset";
import { OpenRouterExtractionProvider, DEFAULT_MODEL } from "./openrouter";
import { jobApplicationSchema } from "../../domain/application";
import { exportBackup, parseBackup } from "../portability/backup";
import { exportCsv, parseCsv, previewCsv } from "../portability/csv";
const service = new JobExtractionService();
test.each(extractionDataset)("$name", ({ input, expected, unknown }) => {
  const result = service.extract(input);
  for (const [field, value] of Object.entries(expected)) {
    expect(result.fields[field as keyof typeof expected], field).toEqual(value);
    expect(result.provenance[field as keyof typeof expected]).toMatchObject({
      reviewed: false,
      modified: false,
    });
  }
  for (const field of unknown ?? [])
    expect(result.fields[field], field).toBeUndefined();
  expect(result.fields).not.toHaveProperty("expectedSalary");
});
test("inert HTML extracts JSON-LD and does not execute scripts or retain script instructions", () => {
  const result = service.extract({
    text: '<script>window.evil=true</script><script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"Engineer","hiringOrganization":{"name":"Example"}}]}</script><p>Salary: £500 per day</p>',
  });
  expect(result.fields).toMatchObject({
    role: "Engineer",
    company: "Example",
    salaryMin: 500,
    salaryPeriod: "day",
  });
  expect(result.text).not.toContain("window.evil");
  expect(Reflect.get(window, "evil")).toBeUndefined();
});
test("structured values take priority; ambiguous multiple postings are flagged", () => {
  const result = service.extract({
    metadata: JSON.stringify({
      "@type": "JobPosting",
      title: "Engineer",
      hiringOrganization: { name: "Example" },
      baseSalary: {
        currency: "GBP",
        value: { minValue: 40000, maxValue: 50000, unitText: "YEAR" },
      },
    }),
    text: "Role: Designer\nSalary: €600 per day",
  });
  expect(result.fields).toMatchObject({
    role: "Engineer",
    salaryMin: 40000,
    salaryMax: 50000,
    currency: "GBP",
    salaryPeriod: "year",
  });
  const multiple = service.extract({
    metadata: JSON.stringify([
      { "@type": "JobPosting", title: "A" },
      { "@type": "JobPosting", title: "B" },
    ]),
  });
  expect(multiple.fields.role).toBeUndefined();
  expect(multiple.warnings).toHaveLength(1);
});
const catalog = {
  data: [
    {
      id: DEFAULT_MODEL,
      supported_parameters: ["structured_outputs"],
      architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      pricing: { prompt: "0", completion: "0", request: "0" },
    },
    {
      id: "example/model:free",
      pricing: { prompt: "0", completion: "0" },
      supported_parameters: ["structured_outputs"],
      architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    },
    {
      id: "example/paid:free",
      pricing: { prompt: "0.01", completion: "0" },
      supported_parameters: ["structured_outputs"],
      architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    },
  ],
};
const json = (data: unknown) =>
  new Response(JSON.stringify(data), {
    headers: { "content-type": "application/json" },
  });
test("OpenRouter catalogue verifies free models, restricts routing and validates grounded suggestions", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(catalog))
    .mockResolvedValueOnce(
      json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                suggestions: [
                  {
                    field: "company",
                    value: "Example",
                    evidence: "Join Example for a new role",
                  },
                  {
                    field: "role",
                    value: "Fabricated",
                    evidence: "Join Example for a new role",
                  },
                  {
                    field: "salaryMin",
                    value: 500000,
                    evidence: "Join Example for a new role",
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
  const result = service.extract({ text: "Join Example for a new role" });
  const enhanced = await service.enhance(
    result,
    new OpenRouterExtractionProvider("test-key", DEFAULT_MODEL, fetcher),
  );
  expect(enhanced.fields.company).toBe("Example");
  expect(enhanced.fields.role).toBeUndefined();
  expect(enhanced.fields.salaryMin).toBeUndefined();
  expect(enhanced.provenance.company).toMatchObject({
    method: "openrouter",
    explicit: false,
    reviewed: false,
  });
  const request = JSON.parse(String(fetcher.mock.calls[1]![1]?.body));
  expect(request.model).toBe(DEFAULT_MODEL);
  expect(request.provider.max_price).toEqual({
    prompt: 0,
    completion: 0,
    request: 0,
  });
  expect(request.models).toBeUndefined();
  expect(request.messages[1].content).not.toContain("test-key");
});
test("paid models, invalid response, cancellation and blocked URL are handled", async () => {
  const paid = vi.fn<typeof fetch>().mockResolvedValueOnce(json(catalog));
  await expect(
    new OpenRouterExtractionProvider("key", "example/paid:free", paid).extract(
      "advert",
      ["company"],
    ),
  ).rejects.toThrow(/verified as free/);
  expect(paid).toHaveBeenCalledTimes(1);
  const malformed = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(catalog))
    .mockResolvedValueOnce(
      json({ choices: [{ message: { content: "invalid" } }] }),
    );
  await expect(
    new OpenRouterExtractionProvider("key", DEFAULT_MODEL, malformed).extract(
      "advert",
      ["company"],
    ),
  ).rejects.toThrow(/invalid extraction/);
  const signal = AbortSignal.abort();
  const aborted = vi
    .fn<typeof fetch>()
    .mockImplementation(async (_url, init) => {
      init?.signal?.throwIfAborted();
      return json(catalog);
    });
  await expect(
    new OpenRouterExtractionProvider("key", DEFAULT_MODEL, aborted).extract(
      "advert",
      ["role"],
      signal,
    ),
  ).rejects.toBeDefined();
  await expect(
    retrieveAdvertisement(
      "https://example.org",
      undefined,
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("CORS")),
    ),
  ).rejects.toThrow(/Paste the job description/);
});
test("reviewed provenance survives JSON and CSV round trips", () => {
  const result = service.extract(extractionDataset[0]!.input);
  const job = jobApplicationSchema.parse({
    ...result.fields,
    id: "id",
    status: "Saved",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    provenance: result.provenance,
  });
  expect(
    parseBackup(exportBackup({ jobs: [job], activities: [] })).jobs[0],
  ).toEqual(job);
  const parsed = parseCsv(exportCsv([job]));
  expect(previewCsv(parsed, parsed.mapping, "DMY")[0]?.job).toEqual(job);
});

test("competitive salary with bonus percentages and conflicting pay remain unknown", () => {
  const bonus = service.extract({
    text: "Salary: Competitive, with a 10% annual bonus",
  });
  expect(bonus.fields.salaryMin).toBeUndefined();
  const conflict = service.extract({
    text: "Salary: £40000 per year\nSalary: €60000 per year",
  });
  expect(conflict.fields.salaryMin).toBeUndefined();
  expect(conflict.warnings).toContain(
    "Multiple different salary statements found. Enter the applicable pay range manually.",
  );
});
test("direct retrieval uses CORS without credentials and API rate limits are actionable", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response("Company: Example", {
      headers: { "content-type": "text/plain" },
    }),
  );
  expect(
    await retrieveAdvertisement("https://example.org/job", undefined, fetcher),
  ).toBe("Company: Example");
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
    mode: "cors",
    credentials: "omit",
    redirect: "error",
  });
  const rate = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(json(catalog))
    .mockResolvedValueOnce(new Response("", { status: 429 }));
  await expect(
    new OpenRouterExtractionProvider("key", DEFAULT_MODEL, rate).extract(
      "advert",
      ["company"],
    ),
  ).rejects.toThrow(/rate limit/);
});

test("salary parsing rejects malformed ranges and preserves explicit units", () => {
  for (const text of [
    "Salary: £60,00 per year",
    "Salary: £400–negotiable",
    "Salary -500",
    "Salary: GBP 50k–EUR 60k",
  ]) {
    const result = service.extract({ text });
    expect(result.fields.salaryMin, text).toBeUndefined();
    expect(result.fields.salaryMax, text).toBeUndefined();
  }
  expect(
    service.extract({ text: "Salary: £45,000–50k p.a." }).fields,
  ).toMatchObject({ salaryMin: 45000, salaryMax: 50000, salaryPeriod: "year" });
});

test("partial structured salary metadata cannot relabel conflicting text amounts", () => {
  const result = service.extract({
    metadata: JSON.stringify({
      "@type": "JobPosting",
      baseSalary: { currency: "GBP", value: { unitText: "YEAR" } },
    }),
    text: "Salary: €500 per day",
  });
  expect(result.fields.salaryMin).toBeUndefined();
  expect(result.warnings.join(" ")).toContain("conflict");
});
