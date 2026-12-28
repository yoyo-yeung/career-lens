import { capturePolicy } from './capturePolicy';
import { readPageSnapshot } from './readPage';
import { validateSnapshot } from './capturePayload';

export async function captureActiveTab() {
  if (
    typeof chrome === 'undefined' ||
    !chrome.tabs?.query ||
    !chrome.scripting?.executeScript
  ) {
    throw new Error(
      'Open CareerLens Job Capture from the browser extension toolbar.',
    );
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    throw new Error(
      'Open a regular HTTP or HTTPS job advertisement and click the extension toolbar icon.',
    );
  }
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'ISOLATED',
      func: readPageSnapshot,
      args: [capturePolicy],
    });
    if (!injection?.result) throw new Error('No capture was returned.');
    return validateSnapshot(injection.result);
  } catch {
    throw new Error(
      'This page cannot be captured. Open the vacancy itself, or select its visible text on a supported page and try again.',
    );
  }
}
