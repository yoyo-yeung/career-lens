import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';
void broadcastResponseToMainFrame().catch(() => {
  document.body.textContent =
    'Authorisation could not be completed. Close this window and try again.';
});
