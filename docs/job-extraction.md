# Job capture, extraction and summarisation

CareerLens captures user-provided vacancy data in the browser. A job URL is a reference to the original advertisement. Entering or importing a URL does not trigger a request to that website. There is no server, scraping proxy or CORS workaround.

## Add an application

Open Applications → New application. The capture method selector supports:

- **Manual entry** — enter the known fields directly. Paste original description text into the form if available. Save with or without a summary.
- **Paste description or HTML** — paste the full advertisement. Choose local or AI extraction and independently choose disabled, local or AI-assisted summarisation. Click Extract and preview.
- **Import JobPosting JSON-LD** — paste JSON or select a JSON/JSON-LD file containing a single Schema.org JobPosting, optionally within an array or an `@graph`. The original description value is retained, including HTML when supplied.
- **Import extension capture** — paste or upload the versioned browser extension JSON payload described below.

Review the extracted values, supporting evidence, conflicting suggestions and missing fields. The editable form is populated with suggested values. Company and job title are required for saving; use the explicit value **Unknown** if the advertisement does not supply them. Other missing values remain blank. Correct the extracted information before saving. Personal expected salary is a separate manual field and is excluded from extraction.

The paste method also includes clearly labelled fictional advertisements for public demos. Their source text and expected extraction behavior are maintained in `src/domain/jobs/fixtures.ts` and the extraction evaluation tests.

## Browser extension payload

CareerLens accepts version 1 of the following JSON contract. The optional Chrome/Edge extension gathers these values from the page the user is viewing and exports or copies the JSON for the user to import. Build and install it using the [browser extension guide](browser-extension.md).

```json
{
  "type": "careerlens-job-capture",
  "version": 1,
  "source": "job-advertisement",
  "url": "https://example.test/vacancy/123",
  "description": "Company: Fictional Example Ltd\nJob title: Engineer",
  "fields": {
    "company": "Fictional Example Ltd",
    "jobTitle": "Engineer",
    "jobReference": "123",
    "workingArrangement": "Hybrid"
  },
  "jobPosting": {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    "title": "Engineer",
    "hiringOrganization": { "name": "Fictional Example Ltd" }
  }
}
```

The type and version are required. The optional source marker, when present, must be job-advertisement. An optional pageTitle identifies the page for reference and does not set the job title. At least one of description (or text), jobPosting or fields is required. The jobPosting value may contain a single JobPosting in an array or graph. The optional fields object accepts the extraction field names and their domain types. Unknown properties are ignored. A user-entered reference URL takes priority over the payload URL. Only the advertisement description and validated field evidence are kept; unrelated payload properties are discarded.

## Extraction architecture

`JobExtractionService` combines interchangeable providers.

1. Explicit values supplied with the capture have first priority.
2. `StructuredMetadataExtractor` reads validated JobPosting fields, including organization, identifier, location and monetary amount/quantitative value.
3. `RuleBasedJobExtractor` reads labelled fields and supported common patterns from visible advertisement text. English and selected Chinese labels, currency codes, unambiguous salary amounts and time units, skill sections and calendar dates are supported.
4. `OpenRouterJobExtractor`, when explicitly enabled and opted into for this capture, suggests additional grounded fields. AI findings must supply a source quote and a value found in that quote. Structured and explicit values retain priority, conflicts are highlighted, and AI suggestions are marked for review.

Unrecognized values remain unknown. A dollar or yen sign alone is ambiguous, so currency is left blank unless an unambiguous code or symbol is supplied. Salary expectation, bonus-only and unrelated monetary values are excluded. Missing or contradictory salary bounds need user review. Required and desirable skills are extracted separately when labels support that distinction.

HTML is read through an inert detached template; scripts, styles and embedded elements are removed for processing. The original description is stored verbatim and shown as escaped text. JSON-LD identifiers and URLs are validated, and no arbitrary links or assets are fetched. Prompt-like text is treated as untrusted source data, recognizable instruction injection is excluded from extraction, and AI suggestions require supporting advertisement quotes. Human review remains important for ambiguous wording.

## Optional OpenRouter

Settings → Optional integrations lets the user enable AI globally, enter or clear a session API key, choose a preferred verified free model and set independent defaults for extraction and summarisation.

The API key exists only in transient browser memory and is cleared on page reload. Global enablement, model and processing defaults are non-secret preferences and may be backed up. A per-capture consent checkbox is required for AI processing, even when defaults are enabled. Model catalog queries occur only on an explicit model refresh or an AI action; no external requests occur when AI is disabled.

The client uses the fixed base URL `https://openrouter.ai/api/v1` with `/models` and `/chat/completions`. The default model is `openrouter/free`. Compatible selectable models are explicit `:free` variants whose catalog text-inference pricing is verified as zero. Availability and pricing are checked again before every completion. Requests use zero provider price limits, contain no paid model fallback, and use JSON Schema output where supported (or JSON object mode where available). Zod validates every response before it is used. No web-search, tool or paid add-on is requested.

The client sends only the selected advertisement text after inert HTML conversion, excluding recognizable injection lines. No application notes, salary expectations, contacts, email matching records, mailbox data or authentication state are included in the prompt. Identifiable email-header content is rejected before networking. The user must select the vacancy description itself and confirm consent.

Free models can be unavailable or rate-limited. Each catalog/completion request has a 30-second timeout and supports cancellation. Completion requests allow up to 4,096 output tokens and disable reasoning where the catalog explicitly confirms it is optional and supports the `none` effort. AI summaries request concise, grounded excerpts. Truncated responses are rejected with a token-limit message. AI extraction failures keep local suggestions; AI summary failures use the local extractive summary. Provider failures are presented in the review. No retry automatically selects a paid model.

Official implementation references:

- [OpenRouter free models router](https://openrouter.ai/docs/guides/routing/routers/free-router)
- [Model catalog and pricing](https://openrouter.ai/docs/api_reference/models)
- [Provider routing and price limits](https://openrouter.ai/docs/guides/routing/provider-selection)
- [Structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs)

## Independent summary choices

`JobSummarisationService` has three independent modes.

| Mode        | Behavior                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Disabled    | No summary is created.                                                                                                                                                |
| Local       | Selects relevant verbatim source passages, or explicitly available extracted fields when no suitable source passages are present.                                     |
| AI-assisted | Organizes source-supported excerpts into role overview, responsibilities, required skills, desirable skills and employment details. Unsupported excerpts are removed. |

Local extraction can be combined with any summary mode. AI extraction can also be combined with any summary mode. A summary is never required to save. Edit an existing application to regenerate a summary using local or explicitly consented AI processing, directly edit it, or delete it. Save the application to persist the change. Original source content is preserved independently.

## Persistence and evaluation

Application records store optional capture method, extraction evidence (suggested value, source/provider, supporting text and uncertainty), and summary method. Evidence reflects the original suggestion even if corrected during review. The original description and generated summary remain separate. These additive fields work with existing IndexedDB records and version 1/2 JSON backups. CSV version 2 appends the capture method, JSON-encoded evidence and summary method to the version 1 column order; version 1 imports remain supported.

Unit tests use fictional advertisements and mocked OpenRouter responses to evaluate structured metadata, text and multilingual extraction, missing values, salary periods, invalid inputs, inert HTML, prompt injection, independent processing configurations, free-model verification, rate limits, timeout and cancellation, email rejection and summary persistence. Browser tests cover capture, correction, deletion/regeneration, settings, session keys and per-import consent. No real API credential is needed for these tests.
