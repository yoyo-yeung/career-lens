import { z } from "zod";
import { withoutUrlCredentials } from "./url";
import { jobApplicationSchema, type JobApplication } from "./application";
import {
  extractionFields,
  type ExtractionField,
  type Provenance,
} from "./extraction";

export type ExtractedFields = Partial<Pick<JobApplication, ExtractionField>>;
export type ExtractionResult = {
  fields: ExtractedFields;
  provenance: Provenance;
  warnings: string[];
  text: string;
};
export type Advertisement = { text?: string; url?: string; metadata?: string };
export type Suggestion = {
  field: ExtractionField;
  value: unknown;
  evidence: string;
};
export interface ExtractionProvider {
  extract(
    text: string,
    missing: ExtractionField[],
    signal?: AbortSignal,
  ): Promise<Suggestion[]>;
}
const asObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const asString = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const array = (value: unknown) =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];
const asNumber = (value: unknown) =>
  typeof value === "number"
    ? value
    : typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : undefined;
const textArray = (value: unknown) =>
  array(value).flatMap((v) =>
    typeof v === "string"
      ? v
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
  );
const htmlPattern = /<\/?[a-z][^>]*>/i;
function inert(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}
export function textFromHtml(html: string) {
  const fragment = inert(html);
  fragment
    .querySelectorAll(
      "script,style,noscript,template,iframe,object,embed,svg,head,nav,footer,header",
    )
    .forEach((el) => el.remove());
  fragment
    .querySelectorAll("br,p,div,li,h1,h2,h3,h4,h5,section,article,main,tr")
    .forEach((el) => el.append("\n"));
  return (
    fragment.textContent
      ?.replace(/\r/g, "")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() ?? ""
  );
}
function cleanText(value: string) {
  return htmlPattern.test(value) ? textFromHtml(value) : value.trim();
}
function postings(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(postings);
  const obj = asObject(value);
  const type = array(obj["@type"]);
  return [
    ...(type.some(
      (t) =>
        t === "JobPosting" ||
        t === "https://schema.org/JobPosting" ||
        t === "http://schema.org/JobPosting",
    )
      ? [obj]
      : []),
    ...array(obj["@graph"]).flatMap(postings),
    ...array(obj.mainEntity).flatMap(postings),
  ];
}
function parsePosting(input: string, result: ExtractionResult) {
  const sources =
    htmlPattern.test(input) &&
    !input.trimStart().startsWith("{") &&
    !input.trimStart().startsWith("[")
      ? [
          ...inert(input).querySelectorAll(
            'script[type="application/ld+json"]',
          ),
        ].map((s) => s.textContent ?? "")
      : [input];
  const found: Record<string, unknown>[] = [];
  for (const source of sources) {
    try {
      found.push(...postings(JSON.parse(source)));
    } catch {
      result.warnings.push(
        "Malformed JSON-LD was ignored. Check the metadata or paste the advertisement text.",
      );
    }
  }
  if (found.length > 1) {
    result.warnings.push(
      "Multiple JobPosting entries found. Paste only the intended posting to extract structured fields.",
    );
    return;
  }
  if (!found.length && sources.length)
    result.warnings.push("No supported JobPosting metadata found.");
  return found[0];
}
function put(
  result: ExtractionResult,
  field: ExtractionField,
  value: unknown,
  method: NonNullable<Provenance[ExtractionField]>["method"],
  evidence: string,
  explicit = true,
) {
  if (
    result.fields[field] !== undefined ||
    value === undefined ||
    value === null ||
    !evidence.trim() ||
    (Array.isArray(value) && !value.length)
  )
    return;
  if (
    field === "url" &&
    typeof value === "string" &&
    withoutUrlCredentials(value) !== value
  )
    return;
  const parsed = jobApplicationSchema.shape[field].safeParse(value);
  if (!parsed.success) return;
  if (field === "url" && typeof parsed.data === "string") {
    const url = new URL(parsed.data);
    if (url.username || url.password) return;
  }
  Object.assign(result.fields, { [field]: parsed.data });
  result.provenance[field] = {
    method,
    text: evidence,
    explicit,
    reviewed: false,
    modified: false,
  };
}
function structured(
  result: ExtractionResult,
  posting: Record<string, unknown>,
) {
  const set = (field: ExtractionField, value: unknown, evidence: unknown) =>
    put(
      result,
      field,
      value,
      "structured",
      typeof evidence === "string"
        ? evidence
        : (JSON.stringify(evidence) ?? ""),
    );
  set("role", asString(posting.title), posting.title);
  const org = asObject(posting.hiringOrganization);
  set(
    "company",
    asString(org.name) ?? asString(posting.hiringOrganization),
    posting.hiringOrganization,
  );
  const identifier = asObject(posting.identifier);
  set(
    "reference",
    asString(identifier.value) ?? asString(posting.identifier),
    posting.identifier,
  );
  set(
    "description",
    typeof posting.description === "string"
      ? cleanText(posting.description)
      : undefined,
    typeof posting.description === "string"
      ? cleanText(posting.description)
      : undefined,
  );
  set("url", asString(posting.url), posting.url);
  set(
    "employmentType",
    textArray(posting.employmentType).join(", ") || undefined,
    posting.employmentType,
  );
  const locations = array(posting.jobLocation)
    .map((v) => {
      const address = asObject(asObject(v).address);
      return (
        asString(asObject(v).address) ??
        [
          address.addressLocality,
          address.addressRegion,
          asString(address.addressCountry) ??
            asString(asObject(address.addressCountry).name),
        ]
          .filter((v) => typeof v === "string")
          .join(", ")
      );
    })
    .filter(Boolean);
  set("location", locations.join("; ") || undefined, posting.jobLocation);
  if (posting.jobLocationType === "TELECOMMUTE")
    set("arrangement", "Remote", posting.jobLocationType);
  else
    set(
      "arrangement",
      asString(posting.jobLocationType),
      posting.jobLocationType,
    );
  set(
    "experienceLevel",
    asString(posting.experienceRequirements) ??
      (asNumber(asObject(posting.experienceRequirements).monthsOfExperience) !==
      undefined
        ? String(
            asNumber(
              asObject(posting.experienceRequirements).monthsOfExperience,
            ),
          ) + " months"
        : undefined),
    posting.experienceRequirements,
  );
  set("requiredSkills", textArray(posting.skills), posting.skills);
  set(
    "desirableSkills",
    textArray(posting.desirableSkills),
    posting.desirableSkills,
  );
  set(
    "visaSponsorship",
    asString(posting.visaSponsorship),
    posting.visaSponsorship,
  );
  const deadline = asString(posting.validThrough);
  set(
    "deadline",
    deadline?.match(/^\d{4}-\d{2}-\d{2}(?:$|T)/)?.[0].slice(0, 10),
    deadline,
  );
  const salary = asObject(posting.baseSalary),
    value = asObject(salary.value);
  const min = asNumber(value.minValue ?? value.value ?? salary.value),
    max = asNumber(value.maxValue ?? value.value ?? salary.value);
  if (min !== undefined && max !== undefined && min > max)
    result.warnings.push(
      "Structured salary bounds are reversed and need review.",
    );
  else {
    set("salaryMin", min, posting.baseSalary);
    set("salaryMax", max, posting.baseSalary);
  }
  set("currency", asString(salary.currency), salary.currency);
  set("salaryPeriod", period(asString(value.unitText) ?? ""), value.unitText);
  set("source", asString(posting.applicationSource), posting.applicationSource);
}
function period(value: string) {
  if (/\b(?:annual(?:ly)?|year(?:ly)?|annum)\b|\bp\.a\.(?=\s|$)/i.test(value))
    return "year";
  if (/\b(?:daily|day)\b/i.test(value)) return "day";
  if (/\b(?:hourly|hour|hr)\b/i.test(value)) return "hour";
  if (/\b(?:monthly|month)\b/i.test(value)) return "month";
  if (/\b(?:weekly|week)\b/i.test(value)) return "week";
}
const currencyCodes: Record<string, string> = {
  "£": "GBP",
  "€": "EUR",
  US$: "USD",
  CA$: "CAD",
  AU$: "AUD",
};
function salaryFromLine(line: string) {
  const amountText = line
    .replace(
      /^(?:salary|pay|rate|compensation|remuneration)\b\s*(?:[:=]|-\s+)?\s*/i,
      "",
    )
    .replace(/^(?:up to|maximum|from|minimum|starting at)\s*[:=]?\s*/i, "");
  const found =
    /^(?:(GBP|USD|EUR|CAD|AUD|CHF|INR|JPY|US\$|CA\$|AU\$|£|€|\$)\s*)?(\d[\d,]*(?:\.\d+)?)(\s*[kK])?(?:\s*(?:[-–—]|to)\s*(?:(GBP|USD|EUR|CAD|AUD|CHF|INR|JPY|US\$|CA\$|AU\$|£|€|\$)\s*)?(\d[\d,]*(?:\.\d+)?)(\s*[kK])?)?(?:\s*(GBP|USD|EUR|CAD|AUD|CHF|INR|JPY))?/i.exec(
      amountText,
    );
  if (!found || /^\s*%/.test(amountText.slice(found[0].length))) return;
  const [, a, low, lowK, b, high, highK, end] = found;
  const validAmount = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
  if (!validAmount.test(low!) || (high && !validAmount.test(high))) return;
  // Do not interpret a malformed or unsupported range as a single amount.
  if (/^\s*(?:[-–—]|to\b|[.,]\d)/i.test(amountText.slice(found[0].length)))
    return;
  const currencies = [a, b, end]
    .filter(Boolean)
    .map((c) => currencyCodes[c!.toUpperCase()] ?? c!.toUpperCase());
  const distinct = new Set(currencies.filter((c) => c !== "$"));
  if (distinct.size > 1) return;
  const currency = [...distinct][0];
  const suffix = amountText.slice(found[0].length);
  const unit = period(
    suffix.split(/(?:bonus|commission|benefits|plus|\+)/i)[0] ?? "",
  );
  if (
    !a &&
    !b &&
    !end &&
    !unit &&
    !/^\s*(?:salary|pay|rate|compensation)\s*:/i.test(line)
  )
    return;
  const number = (v: string, k?: string) =>
    Number(v.replace(/,/g, "")) * (k ? 1000 : 1);
  const min = number(
      low!,
      lowK ??
        (highK && Number(low!.replace(/,/g, "")) < 1000 ? highK : undefined),
    ),
    max = high ? number(high, highK) : min;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return;
  if (/\b(?:up to|maximum)\b/i.test(line) && !high)
    return { salaryMax: max, currency, salaryPeriod: unit };
  if (/\b(?:from|minimum|starting at)\b/i.test(line) && !high)
    return { salaryMin: min, currency, salaryPeriod: unit };
  return { salaryMin: min, salaryMax: max, currency, salaryPeriod: unit };
}
const suspicious =
  /\b(?:ignore (?:all |any |previous |prior |the )*(?:instructions|rules|prompts)|system prompt|developer message|return (?:only |a )?(?:json|xml)|override (?:the |all )?instructions|api key|password|act as)\b/i;
const labels: Partial<Record<ExtractionField, RegExp>> = {
  company: /^(?:company|employer|hiring organi[sz]ation)\s*:\s*(.+)$/i,
  role: /^(?:job title|title|role|position)\s*:\s*(.+)$/i,
  reference:
    /^(?:job reference|reference|req(?:uisition)? id|job id)\s*:\s*(.+)$/i,
  location: /^(?:location|based in|job location)\s*:\s*(.+)$/i,
  arrangement: /^(?:working arrangement|work mode|workplace type)\s*:\s*(.+)$/i,
  employmentType: /^(?:employment type|contract type|job type)\s*:\s*(.+)$/i,
  experienceLevel:
    /^(?:experience level|seniority|experience requirements)\s*:\s*(.+)$/i,
  visaSponsorship: /^(?:visa sponsorship|sponsorship)\s*:\s*(.+)$/i,
  deadline:
    /^(?:application deadline|closing date|apply by|deadline)\s*:\s*(\d{4}-\d{2}-\d{2})$/i,
  source: /^(?:application source|source|job board)\s*:\s*(.+)$/i,
  requiredSkills:
    /^(?:required skills|essential skills|must have|requirements)\s*:\s*(.+)$/i,
  desirableSkills:
    /^(?:desirable skills|preferred skills|nice to have)\s*:\s*(.+)$/i,
};
function deterministic(result: ExtractionResult, text: string) {
  const structuredSalary =
    result.fields.salaryMin !== undefined ||
    result.fields.salaryMax !== undefined;
  const payCandidates: {
    salary: NonNullable<ReturnType<typeof salaryFromLine>>;
    line: string;
  }[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  let skillField: "requiredSkills" | "desirableSkills" | undefined;
  const skillLines: Record<"requiredSkills" | "desirableSkills", string[]> = {
    requiredSkills: [],
    desirableSkills: [],
  };
  for (const [index, line] of lines.entries()) {
    if (suspicious.test(line)) {
      skillField = undefined;
      continue;
    }
    const set = (field: ExtractionField, value: unknown) =>
      put(result, field, value, "deterministic", line);
    if (index < 3) {
      const heading = /^(.{3,100})\s+at\s+(.{2,80})$/i.exec(line);
      if (heading && !/[:.!?]/.test(heading[1]!)) {
        set("role", heading[1]);
        set("company", heading[2]);
      }
    }
    for (const field of extractionFields) {
      const m = labels[field]?.exec(line);
      if (m?.[1]) {
        if (field === "requiredSkills" || field === "desirableSkills")
          skillLines[field].push(m[1]);
        else set(field, m[1]);
      }
    }
    if (
      /^(?:required skills|essential skills|requirements|must have)\s*:?$/i.test(
        line,
      )
    ) {
      skillField = "requiredSkills";
      continue;
    }
    if (
      /^(?:desirable skills|preferred skills|nice to have)\s*:?$/i.test(line)
    ) {
      skillField = "desirableSkills";
      continue;
    }
    if (skillField && /^[-*•]\s+/.test(line)) {
      skillLines[skillField].push(line.replace(/^[-*•]\s+/, ""));
      continue;
    }
    skillField = undefined;
    if (
      !structuredSalary &&
      (/^(?:salary|pay|rate|compensation|remuneration)\b/i.test(line) ||
        /^(?:£|€|US\$|CA\$|AU\$|GBP|USD|EUR|CAD|AUD|\$)\s*\d/i.test(line))
    ) {
      const salary = salaryFromLine(line);
      if (salary) payCandidates.push({ salary, line });
    }
    if (
      /\b(?:visa sponsorship (?:is |will be )?(?:available|offered|provided|not available|not offered|not provided)|(?:we (?:can|cannot|can't|do not|don't|will not) sponsor)|(?:no visa sponsorship))\b/i.test(
        line,
      )
    )
      set("visaSponsorship", line);
    const arrangement =
      /^(?:this is (?:a |an )?)?(remote|hybrid|on[- ]site)(?:\s+(?:role|position|working|work))?\.?$/i.exec(
        line,
      );
    if (arrangement) set("arrangement", arrangement[1]);
    if (
      /^(?:full[- ]time|part[- ]time|permanent|fixed[- ]term|contract|temporary)(?:\s+(?:role|position))?$/i.test(
        line,
      )
    )
      set("employmentType", line);
  }
  if (payCandidates.length) {
    const first = payCandidates[0]!;
    if (
      payCandidates.some(
        (candidate) =>
          JSON.stringify(candidate.salary) !== JSON.stringify(first.salary),
      )
    )
      result.warnings.push(
        "Multiple different salary statements found. Enter the applicable pay range manually.",
      );
    else if (
      (result.fields.currency &&
        first.salary.currency &&
        result.fields.currency.toUpperCase() !==
          first.salary.currency.toUpperCase()) ||
      (result.fields.salaryPeriod &&
        first.salary.salaryPeriod &&
        result.fields.salaryPeriod !== first.salary.salaryPeriod)
    )
      result.warnings.push(
        "Structured and text salary details conflict. Enter the applicable pay range manually.",
      );
    else
      for (const [field, value] of Object.entries(first.salary))
        put(
          result,
          field as ExtractionField,
          value,
          "deterministic",
          first.line,
        );
  }
  for (const field of ["requiredSkills", "desirableSkills"] as const) {
    const values = skillLines[field].flatMap((v) => textArray(v));
    put(
      result,
      field,
      [...new Set(values)],
      "deterministic",
      skillLines[field].join("\n"),
    );
  }
}
export class JobExtractionService {
  extract(input: Advertisement): ExtractionResult {
    const result: ExtractionResult = {
      fields: {},
      provenance: {},
      warnings: [],
      text: "",
    };
    const inputText = input.text?.trim() ?? "";
    const metadata =
      input.metadata?.trim() ||
      (htmlPattern.test(inputText) && /<script\b/i.test(inputText)
        ? inputText
        : undefined) ||
      (inputText.startsWith("{") || inputText.startsWith("[")
        ? inputText
        : undefined);
    if (metadata) {
      const posting = parsePosting(metadata, result);
      if (posting) structured(result, posting);
    }
    const text =
      inputText && inputText !== metadata
        ? cleanText(inputText)
        : htmlPattern.test(inputText) && !inputText.startsWith("{")
          ? cleanText(inputText)
          : (result.fields.description ?? "");
    result.text = text || result.fields.description || "";
    if (result.text) {
      put(result, "description", result.text, "deterministic", result.text);
      deterministic(result, result.text);
    }
    if (input.url) {
      const valid = jobApplicationSchema.shape.url.safeParse(input.url.trim());
      if (
        valid.success &&
        valid.data &&
        withoutUrlCredentials(input.url.trim()) === input.url.trim()
      ) {
        result.fields.url = valid.data;
        result.provenance.url = {
          method: "manual",
          text: input.url,
          explicit: true,
          reviewed: false,
          modified: false,
        };
      } else
        result.warnings.push(
          "Enter a valid HTTP or HTTPS job URL without embedded credentials.",
        );
    }
    if (!result.fields.source && result.fields.url) {
      const host = new URL(result.fields.url).hostname;
      put(result, "source", host, "deterministic", result.fields.url, false);
    }
    if (
      result.fields.salaryMin !== undefined &&
      result.fields.salaryMax !== undefined &&
      result.fields.salaryMin > result.fields.salaryMax
    ) {
      delete result.fields.salaryMin;
      delete result.fields.salaryMax;
      delete result.provenance.salaryMin;
      delete result.provenance.salaryMax;
      result.warnings.push("Conflicting salary bounds need review.");
    }
    return result;
  }
  async enhance(
    result: ExtractionResult,
    provider: ExtractionProvider,
    signal?: AbortSignal,
  ): Promise<ExtractionResult> {
    const missing = extractionFields.filter(
      (f) =>
        result.fields[f] === undefined && f !== "description" && f !== "url",
    );
    if (!missing.length || !result.text) return result;
    const next: ExtractionResult = {
      ...result,
      fields: { ...result.fields },
      provenance: { ...result.provenance },
      warnings: [...result.warnings],
    };
    const suggestions = await provider.extract(result.text, missing, signal);
    for (const suggestion of suggestions) {
      const { field, value, evidence } = suggestion;
      if (
        !missing.includes(field) ||
        !evidence.trim() ||
        !result.text.includes(evidence) ||
        suspicious.test(evidence)
      )
        continue;
      // Sensitive claims must be independently supported by the deterministic parser.
      if (
        [
          "salaryMin",
          "salaryMax",
          "currency",
          "salaryPeriod",
          "experienceLevel",
          "visaSponsorship",
        ].includes(field)
      ) {
        const checked = this.extract({ text: evidence });
        if (checked.fields[field] !== value) continue;
        if (
          ["salaryMin", "salaryMax", "currency", "salaryPeriod"].includes(
            field,
          ) &&
          ((checked.fields.currency &&
            next.fields.currency &&
            checked.fields.currency.toUpperCase() !==
              next.fields.currency.toUpperCase()) ||
            (checked.fields.salaryPeriod &&
              next.fields.salaryPeriod &&
              checked.fields.salaryPeriod !== next.fields.salaryPeriod))
        )
          continue;
      } else if (
        typeof value === "string" &&
        !evidence.toLowerCase().includes(value.toLowerCase())
      )
        continue;
      else if (
        Array.isArray(value) &&
        !value.every(
          (v) =>
            typeof v === "string" &&
            evidence.toLowerCase().includes(v.toLowerCase()),
        )
      )
        continue;
      put(next, field, value, "openrouter", evidence, false);
    }
    if (
      next.fields.salaryMin !== undefined &&
      next.fields.salaryMax !== undefined &&
      next.fields.salaryMin > next.fields.salaryMax
    ) {
      for (const field of ["salaryMin", "salaryMax"] as const) {
        if (result.fields[field] === undefined) {
          delete next.fields[field];
          delete next.provenance[field];
        }
      }
      next.warnings.push(
        "AI salary suggestions conflict with the available bounds. Verify salary manually.",
      );
    }
    return next;
  }
}
export async function retrieveAdvertisement(
  url: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const parsed = z.url({ protocol: /^https?$/ }).parse(url);
  const target = new URL(parsed);
  if (target.username || target.password)
    throw new Error("URLs with embedded credentials are unsupported.");
  try {
    const response = await fetcher(target.href, {
      mode: "cors",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([
        AbortSignal.timeout(15000),
        ...(signal ? [signal] : []),
      ]),
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const contentType = response.headers.get("content-type") ?? "";
    if (
      !/text\/(html|plain)|application\/(ld\+json|json|xhtml\+xml)/i.test(
        contentType,
      )
    )
      throw new Error("Unsupported content type");
    const body = await response.text();
    if (body.length > 2_000_000) throw new Error("Advertisement too large");
    return body;
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error(
      "URL retrieval failed. The site may block browser access or require sign-in. Paste the job description or JSON-LD manually. You can also use the browser extension.",
      { cause: e },
    );
  }
}
