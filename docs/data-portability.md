# Data portability

CareerLens stores application records in IndexedDB on the current browser and origin. Clearing site storage, changing browsers or using a different GitHub Pages origin may make those records unavailable. Download JSON backups regularly and keep them outside the browser. No server or API credentials are needed.

## CSV export

Settings → Data management exports every application, including soft-deleted records, or downloads a blank template. The Applications toolbar exports the current filtered result across all table pages or all explicitly selected active records, including selections hidden by a filter. The table select-all checkbox applies to the current page, and selections carry across pages. Activity history has its own CSV download.

CareerLens CSV format version 2 uses UTF-8 with a byte-order mark, comma delimiters, a header row, CRLF record separators and standard CSV quoting. A multiline cell retains its embedded line breaks. Quotes within quoted cells are doubled. Unicode characters require no transliteration. The stable column order is:

```text
careerlensCsvVersion,id,company,jobTitle,jobUrl,jobReference,originalDescription,generatedSummary,salaryMin,salaryMax,salaryCurrency,salaryPeriod,expectedSalary,location,workingArrangement,employmentType,experienceLevel,requiredSkills,desirableSkills,visaSponsorship,applicationSource,deadline,dateApplied,status,cvVersion,recruiterContact,followUpDate,notes,tags,createdAt,updatedAt,deletedAt,fictional,captureMethod,extractionEvidence,summaryMethod
```

| Field type              | Format                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Version                 | `2` on exported rows; version 1 imports remain supported; blank on manually filled template rows                             |
| Text                    | Unicode text, quoted automatically where needed                                                                              |
| Lists                   | JSON arrays of strings for requiredSkills, desirableSkills and tags; JSON array of evidence objects for extractionEvidence   |
| Salaries                | Nonnegative numbers; blank if unknown                                                                                        |
| Currency                | Three uppercase letters, e.g. GBP                                                                                            |
| Salary period           | Hourly, Daily, Weekly, Monthly, Annual                                                                                       |
| Working arrangement     | On-site, Hybrid, Remote                                                                                                      |
| Calendar dates          | YYYY-MM-DD                                                                                                                   |
| Timestamps              | ISO 8601 UTC, e.g. 2026-01-02T12:00:00.000Z                                                                                  |
| Fictional               | true or false                                                                                                                |
| Status                  | Saved, Applied, Acknowledged, Under review, Recruiter contacted, Assessment, Interview, Offer, Accepted, Rejected, Withdrawn |
| Missing optional fields | Empty cells                                                                                                                  |

Papa Parse prefixes a protective apostrophe to spreadsheet-formula-like cells, including leading whitespace followed by formula operators, leading control characters and full-width operators. Literal leading apostrophes are escaped too. Import reverses this escaping only when the native version marker is present. Keep the marker for native round trips. Third-party CSV text is preserved as provided and protected on subsequent export.

Activity history CSV columns are `id,applicationId,type,previousStatus,newStatus,description,source,timestamp,emailReceivedAt`. It includes deleted applications' events. The application ID joins activity rows to exported application rows. History CSV is intended for inspection and reporting. Use JSON to restore history and other relationships.

## CSV import

1. Select a CSV file in Settings. CareerLens reads its columns locally.
2. Inspect automatic suggestions and assign fields manually where necessary. Common aliases such as Organisation, Employer, Position, Role, Link, Date Submitted and Result are supported. Company and Job Title must be mapped.
3. Preview normalized records and any validation errors. Expand a record to see all fields and changes.
4. Review potential duplicates. Matching IDs, URLs, or company plus reference identify stronger matches. Matching company and job title alone is only a possible match; distinct vacancies can have the same title. Duplicate checks also include earlier rows that will be imported.
5. Resolve each candidate yourself, or explicitly select a global policy. Skip retains existing data; Import separately creates a separate record (including a fresh ID if required); Update uniquely identified vacancies applies only to an unambiguous strong match. Ambiguous and weak matches still require individual review under Update.
6. Correct mapping errors or explicitly exclude invalid rows. Review the final counts and confirm import.

The importer validates salary ranges, allowed statuses, date values, URLs and other fields. Case-insensitive common enum aliases, comma-grouped salaries, comma-separated lists and unambiguous numeric dates are accepted. Ambiguous day/month dates must be converted to YYYY-MM-DD. Native list values are JSON arrays, preserving commas inside individual skills or tags.

Updates affect only explicitly supplied nonblank mutable fields. Unmapped and blank fields retain their previous values. An explicit JSON array `[]` clears a list. An update retains the existing ID, creation time, deletion state, fictional marker, original description and existing capture provenance. A new application uses supplied validated IDs and timestamps or generates them if absent. Import writes and their activity events are atomic; a failure leaves current data intact. If records change after review, refresh duplicate review before confirming again.

Version 2 CSV also appends optional interview date, assessment deadline and personal expected salary currency and period fields. Earlier headers and rows remain valid.

## JSON backup and restoration

JSON is the full-fidelity migration format. Version 2 includes the following top-level fields:

- `version`: 2.
- `applications`: all validated application records, including source descriptions, summaries, CV version labels, salaries, notes, tags, follow-ups, capture evidence, summary method and deletion timestamps.
- `activities`: every application activity, linked by application ID.
- `preferences`: theme, backup reminder interval, last backup date, reminder start date, AI enablement, free-model selection, extraction/summarisation defaults, saved filters and confirmed personal skills.
- `emailMatches`: permitted match metadata (ID, application ID, match time, decision and optional confidence). Confirmed email matching links are stored without mailbox contents.
- `emailUpdates`: optional email review records with hashed message/provider/thread identifiers, classification and candidate evidence, timestamps, review decisions and application/activity links. No subject, sender address, full message body or attachments are included.

Version 1 backups (applications and activities only) remain supported. Future unsupported versions, duplicate IDs, invalid fields and orphaned activity or match references are rejected before mutation. Schema allowlists exclude unrecognized properties, including credentials, OAuth tokens, passwords, raw mailbox contents and authentication state. Structured vacancy URLs have embedded user information and recognizable authentication parameters removed. Free-text fields are intentionally preserved, so avoid entering secrets in descriptions or notes.

Select **Restore JSON backup** and review the validated counts:

- **Merge** adds absent application IDs, retains differing existing records and skips their associated incoming history. For identical applications, absent activity and matching records are added. Conflicting IDs for different eligible activity or match records abort the merge. Existing email review decisions are retained and duplicate message identities are skipped. Existing preferences are retained unless you explicitly select the backup preferences option.
- **Replace** replaces application records, activity history, email review and match metadata, and restores version 2 preferences. Version 1 backups retain local preferences. Type `REPLACE` and confirm explicitly. Create a current backup first if needed.

All restore writes occur in a single IndexedDB transaction, including preferences. If anything fails, the previous state is retained. A change to the workspace after review requires refreshing the restore preview. No database reset or deletion is used during migration or restoration.

## Backup reminders

Settings displays the last backup creation date and allows reminders every 7, 30 or 90 days, or off. The default is 30 days. Reminders appear within the application when due; downloading a JSON backup records its creation time and resets the interval. Browser download completion cannot be verified by the app, so keep the downloaded file in a safe location.
