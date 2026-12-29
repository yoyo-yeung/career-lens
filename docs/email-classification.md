# Recruitment email classification and application matching

CareerLens processes user-supplied recruitment messages entirely inside the browser. The workflow is available from **Email updates** and requires no mailbox connection, API key, backend or AI service. The OpenRouter job-extraction workflow never receives email messages.

## Import and review

1. Open **Email updates**.
2. Enter the email subject and message body. The sender, received date/time, provider message ID and conversation thread ID are optional metadata. Alternatively, choose an exported `.eml` file.
3. Select **Analyse email**. The classifier identifies the message category, suggests a status when appropriate and ranks existing applications. The import itself never changes an application.
4. Review the classification reason, current-session text excerpt and candidate evidence. Ambiguous or weak matches require an explicit application choice. You can also choose an application manually.
5. Review or edit the proposed status and received date. Select **Record in history only** when a message does not warrant a status change, has an unknown date or predates a newer status.
6. Select **Confirm update** to record the confirmed email activity and optional status change. Select **Dismiss message** to close an irrelevant suggestion without changing any application.
7. For an unmatched acknowledgement, select **Create application from acknowledgement**, enter the company/title and any known reference or application date, then confirm creation.

The pending, confirmed and dismissed review queue survives refresh. An imported subject and any short matching excerpt are shown only during the current view session; reimporting an email can bring back those details without creating a duplicate. Reimporting identical content also refreshes pending classification and matching suggestions after rule improvements, while preserving completed review decisions. The review can be performed using the stored classification and candidate evidence after a refresh.

## Fictional demonstrations

Select **Load fictional email demo** to add five fictional applications and 21 labelled example messages to the workspace. Existing applications and prior review decisions are retained, and no demo status change is applied automatically. Fictional messages match and can be confirmed only against fictional applications. Two fictional applications at the same company share a role title, demonstrating why a company/title match is insufficient. The dataset also includes a rejection and an earlier acknowledgement for the same frontend application, so chronology protection can be demonstrated by confirming the rejection first.

The sample selector lets you populate a single fictional message. A thread-only sample can be tried after confirming the matching initial acknowledgement. A duplicate sample demonstrates idempotent import. All sample entities are fictional.

## Email models and safe EML import

`EmailMessage` is a validated transient model containing source, optional provider message ID and thread ID, sender, subject, received timestamp and relevant plain-text content. The EML parser reads common RFC 5322 headers, unfolds headers, decodes RFC 2047 encoded words, handles plain text and HTML bodies with common transfer encodings and character sets, and processes nested MIME multipart containers. Multipart alternatives prefer plain text; HTML-only messages are converted in an inert detached template and common quoted-reply regions are removed. Attachments, named MIME parts, nested attached messages and non-text media are skipped before decoding.

The parser does not execute or display raw HTML, load images, follow links or request network resources. It limits EML files to 8 MB and the processed text to 100,000 characters. Large or less common MIME formats can be imported by pasting the relevant message text. Pasted content is displayed only as escaped text.

An EML's Date header is used as its available date metadata; a user can correct the received timestamp during review. References, In-Reply-To, message IDs and common thread headers provide conversation identifiers when present. Missing metadata remains unknown.

## Deterministic classification

`EmailClassifier` uses ordered, deterministic recruitment-language rules against the subject and current body. Recognizable quoted replies, forwarded blocks and signatures are excluded from current-body analysis. Explicit rejections and employment offers take precedence over courtesy acknowledgements; conflicting outcomes are classified as uncertain. Context and common negations, conditional expressions, moving/cancelling language, and old reply subjects are considered before proposing a status.

| Classification                     | Default status suggestion |
| ---------------------------------- | ------------------------- |
| Application acknowledgement        | Acknowledged              |
| Application under review           | Under review              |
| Recruiter enquiry                  | Recruiter contacted       |
| Assessment invitation              | Assessment                |
| Interview invitation               | Interview                 |
| Interview rescheduling             | Interview                 |
| Interview feedback                 | Record in history only    |
| Rejection                          | Rejected                  |
| Offer                              | Offer                     |
| General recruitment correspondence | Record in history only    |
| Unrelated                          | No status suggestion      |
| Uncertain                          | No status suggestion      |

These rules intentionally leave unsupported or ambiguous wording for human review. Currently the classifier focuses on English recruitment phrasing, including common Unicode punctuation.

## Application matching

`ApplicationMatchingService` compares the current message with active local applications and previously confirmed conversation links. It combines exact matching, sender-domain and recruiter/source evidence, token overlap and Fuse.js job-title similarity.

| Supporting evidence                              | Heuristic points |
| ------------------------------------------------ | ---------------: |
| Exact job reference                              |              100 |
| Previously confirmed conversation thread         |               90 |
| Exact title phrase                               |               45 |
| Company name phrase                              |               30 |
| Sender domain matches vacancy website            |               28 |
| Sender domain matches recruiter/agency contact   |               27 |
| Named recruitment agency matches recorded source |               20 |
| Sender domain resembles company name             |               18 |
| Similar role wording                             |               18 |
| Message within 30 days of application date       |                5 |

Conflicting explicit references, conversation links, company or role information and dates subtract points. A date alone cannot identify an application, and common personal email domains are excluded from sender-domain identity scoring. Candidates with positive identity evidence are ranked with supporting and conflicting reasons. The top candidate is recommended only when it has at least 40 points, no conflicting evidence, and a margin of at least 25 points over the next candidate. Competing or weak matches require user clarification.

Scores are **heuristic points**, with no statistical probability interpretation. A suggested match is editable and never causes an automatic status change.

## Chronology and transactions

Every confirmation rechecks the current application and its activity history inside the same IndexedDB write transaction. Status changes require a received timestamp on or after the application date and strictly later than the latest recorded status observation. For an initial historical Applied record, the supplied application date is the baseline. Later manual status changes use their activity timestamps; earlier confirmed email changes use the message received timestamps where available. An unknown, older or equally dated conflicting message can still be recorded in the timeline without altering the status. Explicitly confirming the current status records that decision without creating another status transition. When dated, the decision also protects against earlier conflicting email updates. Explicit status corrections inform analytics even when the selected status was already present.

Confirmation writes the application, activity event, matching link and confirmed review together. Dismissal changes only the review state. Application creation from an acknowledgement is also transactional. A failure rolls back the whole operation, and a repeated confirmation cannot apply another change.

## Data minimisation and backups

IndexedDB database version 3 adds an email review table to the existing application database. `EmailMessage` remains transient. Persisted `EmailUpdate` records retain only:

- SHA-256 hashes of the message content fingerprint and any provider message/thread identifiers.
- Sender domain, available received date and import date.
- Category, status suggestion and non-content rule explanations.
- Candidate application IDs, heuristic points and supporting/conflicting evidence.
- Review decision, selected application, linked activity ID and confirmed status, when applicable.

The provider identifier, when available, is the primary identity key. Otherwise the normalized sender/subject/content fingerprint identifies the message. Identical content with different explicit provider IDs can represent separate messages; a copy lacking a provider ID can be recognized against the existing fingerprint. Duplicate checks run inside the same transaction as insertion. A later imported file can fill missing hashed provider/thread identifiers for a pasted copy while keeping its original review ID and decision.

Complete email bodies, raw subjects, sender addresses, attachments, credentials and authentication state are excluded from the database and exports. The allowed email review metadata is included in the additive version 2 JSON backup field `emailUpdates` alongside existing `emailMatches`. A previous version 1 or 2 backup without this field remains readable. Merge preserves existing review decisions; confirmed replacement restores the selected backup. Application history CSV includes the optional email received timestamp. The main site's AI preferences do not affect email processing.

## Labelled fixture evaluation

Run the measured evaluation with:

```sh
npm test -- --run src/domain/email/email.test.ts
```

The test reports metrics from the 22 hand-labelled fictional messages in `fixtures.ts`. Matching evaluation uses the five fictional application records and one previously confirmed thread reference. The duplicate fixture and transactional/chronology tests are assessed separately.

The latest development-fixture evaluation produced these results.

| Metric                                          | Measured result |
| ----------------------------------------------- | --------------: |
| Classification accuracy                         |    22/22 (100%) |
| Micro precision                                 |            100% |
| Micro recall                                    |            100% |
| Macro precision                                 |            100% |
| Macro recall                                    |            100% |
| Top-1 matching on unambiguous labelled examples |    16/16 (100%) |
| Ambiguity detection                             |             3/3 |
| Unmatched detection                             |             3/3 |

| Classification         | Labelled messages | Precision | Recall |
| ---------------------- | ----------------: | --------: | -----: |
| Acknowledgement        |                 5 |      100% |   100% |
| Under review           |                 3 |      100% |   100% |
| Recruiter enquiry      |                 1 |      100% |   100% |
| Assessment invitation  |                 1 |      100% |   100% |
| Interview invitation   |                 2 |      100% |   100% |
| Interview rescheduling |                 1 |      100% |   100% |
| Interview feedback     |                 1 |      100% |   100% |
| Rejection              |                 1 |      100% |   100% |
| Offer                  |                 1 |      100% |   100% |
| General recruitment    |                 2 |      100% |   100% |
| Unrelated              |                 2 |      100% |   100% |
| Uncertain              |                 2 |      100% |   100% |

These results measure the synthetic development fixtures used to exercise and refine the rules. No independent production mailbox evaluation has been performed.

Unit tests also cover MIME decoding, attachment exclusion, inert HTML, contradictory wording, deduplication, ambiguous selection, unknown/older dates, transactional rollback, unmatched acknowledgement creation and backup recovery. Browser workflows exercise import and review on desktop and mobile using synthetic data.
