# Local email review

CareerLens uses pasted recruitment messages, imported .eml files and fictional demonstration emails. Open **Email updates** to classify a message, inspect matching evidence and confirm or dismiss the suggested application update.

Connected Gmail and Outlook integrations were removed from the public GitHub Pages demo to keep it credential-free and avoid OAuth registration and approval requirements. There is no mailbox authorisation, connected-account configuration or background synchronisation in the application. A future Gmail connector would require a Google OAuth web client with authorised JavaScript origins and an approved read-only restricted scope; an Outlook connector would require a Microsoft Entra SPA application registration with an exact redirect URI and delegated Mail.Read consent. No private client secret would belong in a static application. Browser-only monitoring cannot be guaranteed while the application is closed. See the [Google scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes) and [Microsoft Graph delegated permissions](https://learn.microsoft.com/en-us/graph/permissions-reference#mailread).

Previously imported email reviews, matching references and confirmed application history remain readable in IndexedDB and JSON backups. Earlier sync configuration is no longer used. If you authorised an earlier version of CareerLens, you can manage its consent from [Google account permissions](https://myaccount.google.com/permissions), [Microsoft personal account consent](https://account.live.com/consent/Manage) or [Microsoft organisational app permissions](https://myapps.microsoft.com/).

See [Email classification](email-classification.md) for manual import, demonstration data and matching behaviour.
