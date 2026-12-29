import { Download } from 'lucide-react';

export default function ExtensionSetup({
  expanded = false,
}: {
  expanded?: boolean;
}) {
  return (
    <div className="extension-setup">
      <p>
        Capture job advertisements from an open tab in Chrome or Microsoft Edge.
      </p>
      <a
        className="secondary-button"
        href={`${import.meta.env.BASE_URL}downloads/careerlens-job-capture.zip`}
        download="careerlens-job-capture.zip"
      >
        <Download size={16} aria-hidden="true" /> Download extension (ZIP)
      </a>
      <details open={expanded || undefined}>
        <summary>Installation and usage instructions</summary>
        <ol>
          <li>Download the ZIP and extract it into a permanent folder.</li>
          <li>
            Open <code>chrome://extensions</code> in Chrome or{' '}
            <code>edge://extensions</code> in Microsoft Edge by typing the
            address into the browser address bar.
          </li>
          <li>
            Enable Developer mode and choose <strong>Load unpacked</strong>.
          </li>
          <li>
            Select the extracted folder containing <code>manifest.json</code>.
          </li>
          <li>Pin CareerLens Job Capture from the browser extensions menu.</li>
          <li>
            Open a job advertisement, click the extension, review the capture,
            and choose <strong>Copy capture JSON</strong> or{' '}
            <strong>Download JSON</strong>.
          </li>
          <li>
            In CareerLens, open Applications → New application → Import
            extension capture. Paste the JSON or choose its file, then extract,
            review and save.
          </li>
        </ol>
        <p>
          Desktop Chrome and Edge support this unpacked installation. Keep the
          extracted folder for the extension to work. Capture runs locally when
          you click the extension.
        </p>
      </details>
    </div>
  );
}
