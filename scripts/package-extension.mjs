// Package the already-built and tested unpacked extension for Pages and CI.
import console from 'node:console';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const extension = join(root, 'extension', 'dist');
const manifest = JSON.parse(
  readFileSync(join(extension, 'manifest.json'), 'utf8'),
);
if (manifest.manifest_version !== 3 || !manifest.action?.default_popup)
  throw new Error('Build the Manifest V3 extension before packaging.');

const destination = join(root, 'public', 'downloads');
mkdirSync(destination, { recursive: true });
copyFileSync(join(root, 'LICENSE'), join(extension, 'LICENSE'));
copyFileSync(join(root, 'LICENSE'), join(root, 'public', 'LICENSE'));
const temporary = mkdtempSync(join(destination, '.package-'));
const archive = join(temporary, 'careerlens-job-capture.zip');
const output = join(destination, 'careerlens-job-capture.zip');
try {
  execFileSync('zip', ['-X', '-q', '-r', archive, '.'], {
    cwd: extension,
    stdio: 'inherit',
  });
  renameSync(archive, output);
  console.log('Extension archive: ' + output);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
