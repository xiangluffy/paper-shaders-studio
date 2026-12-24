import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'helper-downloads');
const mac = path.join(root, 'release', 'FocusLab-Wallpaper-Helper-macOS.zip');
const windows = process.env.FOCUSLAB_WINDOWS_HELPER_ZIP
  ? path.resolve(process.env.FOCUSLAB_WINDOWS_HELPER_ZIP)
  : path.join(root, 'FocusLab-Wallpaper-Helper-Windows-x64.zip');
fs.mkdirSync(out, { recursive: true });
if (!fs.existsSync(mac)) throw new Error(`Missing ${mac}; run npm run package:mac-helper first.`);
fs.copyFileSync(mac, path.join(out, path.basename(mac)));
const entries = [['darwin', path.basename(mac)]];
if (fs.existsSync(windows)) {
  fs.copyFileSync(windows, path.join(out, 'FocusLab-Wallpaper-Helper-Windows-x64.zip'));
  entries.push(['win32', 'FocusLab-Wallpaper-Helper-Windows-x64.zip']);
} else console.warn('Windows test package is absent; its download stays disabled. Set FOCUSLAB_WINDOWS_HELPER_ZIP to the downloaded Actions ZIP.');
const packages = Object.fromEntries(entries.map(([platform, name]) => {
  const bytes = fs.readFileSync(path.join(out, name));
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes.length < 1024) throw new Error(`Not a valid helper ZIP: ${name}`);
  return [platform, { name, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }];
}));
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ packages }, null, 2));
console.log(JSON.stringify({ directory: out, files: fs.readdirSync(out).map((name) => ({ name, bytes: fs.statSync(path.join(out, name)).size })) }, null, 2));
