import { broadcastResponseToMainFrame } from "@azure/msal-browser/redirect-bridge";
void broadcastResponseToMainFrame().catch(() => {
  document.body.textContent =
    "Microsoft authorisation could not complete. Close this window and retry in CareerLens.";
});
