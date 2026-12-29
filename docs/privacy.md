# CareerLens privacy

CareerLens is a static browser application. Application records and review history are stored locally in IndexedDB. Email integration is optional and disabled until you connect a provider. The developers operate no mailbox-processing server.

When you connect Gmail or Outlook, the browser communicates directly with the selected identity and mailbox API. It requests read-only access to email, and uses the date and filter preferences you choose. The access permission covers the mailbox. CareerLens requests message text only for processing relevant recruitment messages and does not send, modify or delete mail. Attachments are not fetched separately or processed. HTML is converted to inert text; remote images and links are not loaded automatically. Complete bodies, subjects and sender addresses remain transient. Pending review records contain hashed identifiers, sender domain, time, classification and matching evidence, decision state and permitted provider message links. Manual imports use the same local processing pipeline.

Mailbox content is never sent to OpenRouter, another AI provider or analytics service. Data obtained from Google APIs is used only to provide the visible recruitment tracking feature and is subject to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy) and its Limited Use requirements. Microsoft mailbox access is subject to applicable [Microsoft Graph terms](https://learn.microsoft.com/en-us/legal/microsoft-apis/terms-of-use).

OAuth tokens and authentication state are held in memory for the current page session. Microsoft uses MSAL's memory cache; Google uses GIS. Public client IDs, sync preferences, account hashes embedded in checkpoint keys, opaque sync references and last sync counts are browser-local configuration excluded from JSON backups and CSV exports. Backups can contain permitted derived review metadata and confirmed history; protect any downloaded files.

Disconnect in Settings to clear session access and remove local mailbox data with explicit confirmation. Gmail attempts to revoke the OAuth grant; Google and Microsoft account permission pages allow removal of consent. CareerLens retains user-confirmed application history and records as part of the user's tracker. You can delete these records separately and clear site storage to remove all browser-local data. Existing exported backups remain under your control and must be deleted separately if desired.

GitHub Pages hosts the static files. Its privacy practices apply to access to that website. Clearing browser storage may erase CareerLens records; download backups as needed.

The deployed app provides this policy at `privacy.html` relative to its repository path, including a link from Settings.
