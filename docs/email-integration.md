# Optional Gmail and Outlook integration

CareerLens supports browser-only, user-authorised mailbox reading. Pasted emails, EML files and fictional samples remain usable without an account. Both adapters feed the same deterministic local classifier, matching service and pending review queue. No status is changed until you confirm it.

## Gmail registration

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the Gmail API under APIs & Services.
2. In Google Auth Platform, configure Branding with the application name, support email and developer contact. For a deployed app, supply the homepage, privacy policy (the deployed `privacy.html` page) and authorised domain requested by Google. See [Google client setup](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid).
3. Under Audience, choose External for personal Gmail accounts (or Internal for eligible Workspace organisations). While testing, add the authorised test users explicitly.
4. Under Data Access, add `https://www.googleapis.com/auth/gmail.readonly`.
5. Under Clients, create an OAuth client of type **Web application**. Add authorised JavaScript origins such as `http://localhost:5173`, `http://localhost:4173` and `https://YOUR-USERNAME.github.io`. Origins contain the scheme, host and port, without the repository path. Use the origin displayed in CareerLens Settings for your deployment.
6. Copy the public OAuth client ID into Settings → Email integration → Gmail. Leave the client secret in Google Cloud. The GIS browser token flow uses a consent popup and does not require a redirect URI.
7. Click Connect to load the Google Identity Services library; once ready, click Connect again to open the consent popup from a user gesture. Use an authorised test account, grant read-only access, and click Sync now.

The scope is restricted. Public release requires Google's applicable verification of the permitted use case, privacy policy, domains and restricted scope; Google may require additional security assessment. Testing mode is for listed test users and is not public approval. Workspace administrators can restrict access. Review the [scope classifications](https://developers.google.com/workspace/gmail/api/auth/scopes), [restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification), and [Workspace data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) before public distribution. This project has not obtained OAuth approval. The [GIS token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model) delivers short-lived access tokens to memory; reauthorisation requires an explicit user gesture.

## Microsoft registration

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), open App registrations → New registration.
2. Select **Accounts in any organisational directory and personal Microsoft accounts** for the application's common authority. Register the app.
3. Under Authentication, add the **Single-page application** platform and its redirect URIs, for example `http://localhost:5173/auth-redirect.html`, `http://localhost:4173/auth-redirect.html`, and `https://YOUR-USERNAME.github.io/career-lens/auth-redirect.html`. Use the exact deployed URL shown in Settings. The dedicated Vite-built page runs the MSAL v5 redirect bridge. No implicit grant checkboxes or client secret are needed.
4. Under API permissions, add Microsoft Graph → Delegated permissions → **Mail.Read**. Remove other unnecessary Graph permissions such as User.Read if present. MSAL also requests protocol scopes needed for sign-in and token renewal. Some tenants require administrator consent.
5. Copy the Application (client) ID into Settings → Email integration → Outlook, connect with a permitted Outlook account and click Sync now.

MSAL Browser uses the SPA authorization-code flow with PKCE and memory storage. See [redirect configuration](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri), [MSAL redirect bridge](https://learn.microsoft.com/en-us/entra/msal/javascript/browser/redirect-bridge), [token acquisition](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-spa-acquire-token) and [Graph delegated permissions](https://learn.microsoft.com/en-us/graph/permissions-reference#mailread).

## Sync behaviour

- Authorise explicitly and choose a lookback period. Gmail accepts a Gmail search expression and optional comma-separated label IDs. Outlook accepts a folder ID or well-known name (such as inbox or archive), and comma-separated keywords matched against message subjects and previews before full text retrieval. An empty query/keyword filter broadens the scan. These filters do not restrict OAuth access itself.
- Gmail lists matching messages, then uses history records to retrieve changed messages within the same filter. An expired history cursor triggers a new initial scan. See [Gmail synchronisation](https://developers.google.com/workspace/gmail/api/guides/sync).
- Outlook uses per-folder [Graph delta queries](https://learn.microsoft.com/en-us/graph/delta-query-messages), follows continuation pages and stores the final delta link. Changing account, folder, date range or query creates a new checkpoint. Provider deletion notifications remove matching derived review records and sync references while retaining user-confirmed application history. Delta queries with date filtering have provider limits, including a 5,000-message limit.
- The checkpoint is committed only after the entire scan succeeds. Already imported suggestions are retained on cancellation or failure and deduplicated on retry. Rate limits respect Retry-After with a bounded retry and subsequent cooldown. Expired access requires reauthorisation; MSAL attempts silent renewal during an authorised session.
- Sync now is available from Settings and Email updates. Optional foreground polling only runs when the app is visible, and sync-on-open runs when a session is explicitly reconnected. Closing or refreshing the page clears memory-held credentials, so reopening requires authorisation. No closed-browser sync is scheduled.
- The sync results show new suggestions, duplicates and unrelated messages ignored. Review the queue and follow the original message link when available. Gmail links open the default account, so switch accounts in Gmail if the linked thread is unavailable. Outlook web links depend on the mailbox and provider support.

## Disconnect and delete

Disconnect clears local tokens. Gmail attempts to revoke its grant with the active access token; if unavailable or unsuccessful, remove it at [Google account permissions](https://myaccount.google.com/permissions). Outlook clears the MSAL cache; revoke consent through [My Apps](https://myapplications.microsoft.com/) or your personal Microsoft account's consent management. Disconnecting does not delete your mailbox. Confirm Remove local data in Settings to remove provider-derived suggestions, matching references and checkpoints. User-confirmed application records and activity history remain in the tracker.

## Verification

Automated tests use synthetic API responses and no real credentials. They exercise connection, pagination, incremental checkpoints, expiry, cancellation, throttling and recovery. Live Google and Microsoft mailbox access has not been tested or verified. Optional live testing requires your own OAuth registrations, consent and appropriate test accounts.
