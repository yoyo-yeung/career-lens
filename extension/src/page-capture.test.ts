import { readFileSync } from "node:fs";
import { beforeEach, expect, test } from "vitest";
import { captureActivePosting } from "./page-capture";
import {
  captureSchema,
  extractCapture,
  parseCapture,
  serializeCapture,
} from "../../src/domain/capture";
function fixture(
  name: string,
  path = "/jobs/example?session=private-token#secret",
) {
  history.replaceState({}, "", path);
  const html = readFileSync(
    new URL(
      "../../tests/fixtures/extension/" + name + ".html",
      import.meta.url,
    ),
    "utf8",
  );
  document.documentElement.innerHTML = html;
}
beforeEach(() => {
  window.getSelection()?.removeAllRanges();
});
function getCapture() {
  const result = captureActivePosting();
  if ("error" in result) throw new Error(result.error);
  return captureSchema.parse(result.capture);
}
test("structured fixture only retains allowlisted posting metadata and safe visible text", () => {
  fixture("structured");
  const capture = getCapture();
  expect(capture.method).toBe("structured");
  expect(capture.title).toBe("Data engineer vacancy");
  expect(capture.url).not.toMatch(/session|secret/);
  const serialized = serializeCapture(capture);
  expect(serialized).not.toMatch(
    /secret|private sidebar message|sensitive-input|window.stolen|unrelated organisation/i,
  );
  expect(extractCapture(parseCapture(serialized)).fields).toMatchObject({
    company: "Example Labs",
    role: "Data engineer",
    salaryMin: 40000,
    salaryMax: 50000,
    requiredSkills: ["SQL", "Python"],
  });
});
test("single visible article without metadata excludes private and hidden content", () => {
  fixture("plain");
  const capture = getCapture();
  expect(capture.method).toBe("visible");
  expect(capture.text).not.toMatch(
    /navigation|message|hidden secret|private chat|do not capture/i,
  );
  expect(extractCapture(capture).fields).toMatchObject({
    role: "Designer",
    company: "Example Studio",
    salaryMin: 40000,
  });
});
test("multiple postings require individual selection", () => {
  fixture("multiple");
  expect(captureActivePosting()).toMatchObject({
    error: expect.stringContaining("Several job postings"),
  });
  const articles = document.querySelectorAll("article");
  const range = document.createRange();
  range.selectNodeContents(articles[1]!);
  window.getSelection()!.addRange(range);
  const capture = getCapture();
  expect(capture.method).toBe("selection");
  expect(capture.metadata).toBeUndefined();
  expect(extractCapture(capture).fields).toMatchObject({
    role: "Designer",
    company: "Company B",
  });
});
test("reads dynamically rendered DOM only when requested", () => {
  fixture("dynamic");
  expect(captureActivePosting()).toHaveProperty("error");
  const template = document.querySelector<HTMLTemplateElement>("#job")!;
  document
    .querySelector("#app")!
    .replaceChildren(template.content.cloneNode(true));
  expect(extractCapture(getCapture()).fields).toMatchObject({
    role: "Analyst",
    company: "Dynamic Example",
    salaryMin: 400,
  });
});
test("unsupported content and private route return no capture", () => {
  fixture("unsupported");
  expect(captureActivePosting()).toHaveProperty("error");
  fixture("plain", "/mail/inbox");
  expect(captureActivePosting()).toMatchObject({
    error: expect.stringContaining("private account"),
  });
});
test("malicious markup and malformed metadata cannot execute code or expose unrelated editable content", () => {
  fixture("malicious");
  const capture = getCapture();
  expect(capture.text).not.toMatch(/window.executed|editable secret/);
  expect(Reflect.get(window, "executed")).toBeUndefined();
  expect(extractCapture(capture).fields.salaryMin).toBe(50000);
});
test("strict transfer validates version, URL, unknown fields and content bounds", () => {
  fixture("plain");
  const capture = getCapture();
  const invalid = [
    { ...capture, version: 99 },
    { ...capture, url: "javascript:alert(1)" },
    { ...capture, url: "https://example.com/job?token=secret" },
    { ...capture, apiKey: "secret" },
    { ...capture, text: "" },
    { ...capture, metadata: { "@type": "JobPosting", accessToken: "secret" } },
    { ...capture, text: "x".repeat(150001) },
  ];
  for (const payload of invalid)
    expect(() => parseCapture(JSON.stringify(payload))).toThrow();
  expect(() => parseCapture("{")).toThrow();
  expect(parseCapture(serializeCapture(capture))).toEqual(capture);
});

test("selection containing CSS-hidden text is refused rather than transferred", () => {
  fixture("plain");
  const article = document.querySelector("article")!;
  const hidden = document.createElement("span");
  hidden.style.display = "none";
  hidden.textContent = "private hidden data";
  article.append(hidden);
  const range = document.createRange();
  range.selectNodeContents(article);
  window.getSelection()!.addRange(range);
  expect(captureActivePosting()).toMatchObject({
    error: expect.stringContaining("selection includes hidden"),
  });
});
