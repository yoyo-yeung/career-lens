# CareerLens privacy

CareerLens is a static browser application. Application records, confirmed personal skills and email review history are stored locally in IndexedDB. Recruitment emails are processed only when you paste a message, import an .eml file or choose a fictional demo example. CareerLens does not connect to your mailbox.

Imported HTML is converted to inert text. Attachments are skipped, and remote images and links are not loaded automatically. Complete email bodies, subjects and sender addresses are transient. Review records contain hashed identifiers, sender domain, timestamps, classification and matching evidence, decisions and permitted message references. Mailbox content is never sent to OpenRouter, another AI provider or analytics service.

Structured job URLs are stripped of embedded user information and recognizable authentication query or fragment parameters before storage and export. Optional OpenRouter processing is explicitly initiated for job advertisements. Its API key is kept in memory and excluded from application records and exports. CV text extraction is local, and only the personal skills you confirm are stored.

Earlier versions supported Gmail and Outlook connections. Existing imported review records and confirmed activity history remain readable. Legacy sync configuration is no longer used. Previously authorised access can be removed through [Google account permissions](https://myaccount.google.com/permissions), [Microsoft personal account consent](https://account.live.com/consent/Manage) or [Microsoft organisational app permissions](https://myapps.microsoft.com/).

Backups can include application history, preferences and permitted derived review metadata. Protect any downloaded backups. You can manage application records in CareerLens and clear site storage to remove all browser-local data. Existing exported files remain under your control.

GitHub Pages hosts the static files. Its privacy practices apply to access to that website. Clearing browser storage may erase CareerLens records; download backups as needed.

The deployed app provides this policy at `privacy.html` relative to its repository path, including a link from Settings.
