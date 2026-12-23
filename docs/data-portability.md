# Data portability

Open **Import / export** in the workspace. All parsing, validation, previews and downloads run in the browser. Demo operations apply to the separate demo database. Use the personal workspace to migrate personal records.

## CSV schema version 1

UTF-8 with a byte order mark, comma delimiter, CRLF row separators and a header row. Papa Parse quotes and escapes cells containing commas, quotes and line breaks. Column names are stable and case-sensitive in exports. They are written in the following order (optional exclusions omit columns while retaining the remaining order).

| Columns                                                      | Representation                                                                                 |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| careerlens_csv_version                                       | Literal 1 in every exported data row                                                           |
| id, company, role, url, reference, description               | Text; company and role required                                                                |
| salaryMin, salaryMax, currency, salaryPeriod, expectedSalary | Non-negative decimal numbers for amounts; text for currency and period                         |
| location, arrangement, employmentType, experienceLevel       | Text                                                                                           |
| requiredSkills, desirableSkills                              | JSON arrays of strings                                                                         |
| visaSponsorship, source                                      | Text                                                                                           |
| deadline, applied                                            | ISO calendar dates YYYY-MM-DD                                                                  |
| status                                                       | One of the eleven application statuses                                                         |
| cvVersion, notes                                             | Text                                                                                           |
| tags                                                         | JSON array of strings                                                                          |
| followUp                                                     | ISO calendar date YYYY-MM-DD                                                                   |
| createdAt, updatedAt                                         | ISO UTC timestamps                                                                             |
| provenance                                                   | Optional JSON object containing field-level extraction evidence; appended to version 1 exports |

Missing optional values are empty cells. Empty arrays are represented as `[]`. No pay conversion, invented job dates or inferred status changes are applied. Text follows the domain schema's trimming rules. CSV carries application records; the separately exported history spreadsheet contains careerlens_csv_version, id, applicationId, type, previousStatus, newStatus, description, source, timestamp. Importing an application CSV creates import activity entries rather than replaying history. Use JSON to migrate history and preferences.

### Spreadsheet formula safety

Before encoding each cell, a single apostrophe is added if its first non-whitespace character is =, +, -, or @ (including full-width equivalents), or if it starts with a tab, carriage return, newline or apostrophe. The original database value is untouched. CareerLens reverses exactly this escape when importing version-1 exports. External files without the version marker are interpreted literally. Keep the version marker when editing an export. A spreadsheet may itself rewrite cells or dates when saving; exact fidelity is guaranteed for unmodified CareerLens CSV files. The provenance column is also omitted when any sensitive column is excluded, because evidence may repeat the underlying text. Optional sensitive-column exclusions omit the chosen fields from exported application CSVs. When any exclusion is selected, the activity export also blanks descriptions. Complete JSON exports retain all supported application fields.

## Import

Choose or drop a UTF-8 CSV or TSV file. Delimiter is detected automatically. Common header aliases such as Employer, Job title, Date applied and Min salary are mapped to domain fields. Change any mapping manually. Each source column can be used once. Company and role must be mapped. The preview includes mapped values, validation issues and possible duplicates, with 50 rows per page.

ISO dates are preferred. For non-ISO dates select day/month/year or month/day/year. Slash, dot and hyphen separators are accepted. Salaries support decimal points, grouped thousands commas and common leading or trailing GBP, USD, EUR labels or leading currency symbols. Amounts are normalised to numbers. Explicit GBP, USD and EUR labels and pound or euro symbols establish the advertised currency when no currency column is supplied. Conflicting currency labels or bounds are rejected. A bare dollar sign remains ambiguous. Native exports also round-trip numbers represented using scientific notation. Lists accept JSON arrays or comma, semicolon and pipe-separated strings. Missing IDs and timestamps are generated; missing status defaults to Saved. Invalid values and inconsistent row widths block the import. Correct the source file or mapping and preview again.

Exact IDs, company plus job reference, and URLs (fragment and final slash ignored) are strong matches. Company/title matches are possible duplicates only. Update strategy automatically updates a single strong match; multiple or weak matches require a row decision. Skip and separate strategies apply to any detected match. Individual decisions can override the strategy. Conflicts within the incoming file are also considered. Updates retain the existing ID and creation time and apply mapped nonempty values only. The updated timestamp reflects the import. If the advertised currency changes while updating one bound, include both bounds to avoid relabelling a retained amount. Separate records keep their supplied ID unless it clashes, in which case a fresh ID is assigned.

Confirmation commits the full valid import in a single IndexedDB transaction. Status updates get corresponding timeline entries. If the workspace changed after preview, close and reopen the dialog to review current data.

## JSON backup

The current format is an object containing format (CareerLens), version (2), exportedAt, jobs, activities and portable. Portable contains preferences (dark and table booleans when available) and emailMatches (a list of id, applicationId, provider, messageId and matchedAt). Optional email integrations save only approved message references, with a pseudonymous account key when available. Manual and fictional demo references are also supported. Portable email preferences contain the lookback and refresh settings. Optional skillProfile contains confirmed and unconfirmed skill labels; raw CV text is not retained. No raw message content, client credentials or authorisation state is included. Version 1 (same jobs and activities without portable metadata) migrates with an empty email match list. Unknown versions fail validation.

Export validates and serialises only supported domain fields. Credentials, passwords, access and refresh tokens, raw mailbox contents and authorisation state are outside the backup schema. Free-text application fields are retained as entered. HTTP Basic Auth credentials are removed from existing stored job URLs, URL provenance and JSON backups. New application edits and CSV imports reject embedded URL credentials. Avoid storing secrets or raw messages in free-text notes or descriptions.

Restore validates the entire backup, including unique IDs and application references. Merge matches application IDs and imports their complete backup history and matching records, retaining unrelated local applications and histories. Matching IDs are replaced with the incoming versions. Incoming preferences take precedence when supplied. Replace clears and restores all supported workspace data, including preferences and matching records. Type REPLACE to enable confirmation. Both modes use one transaction and reject ID conflicts with unrelated history or matching records. Merge also refuses matching the same provider/account/message reference to an unrelated local record, including a legacy reference without an account key. Successful restore clears transient email sessions so restored preferences are used when the panel is next opened. No data is deleted before successful validation. Keep a backup file in a secure location outside browser storage.
