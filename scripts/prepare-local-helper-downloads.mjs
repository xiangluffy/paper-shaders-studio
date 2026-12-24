import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'helper-downloads');
const mac = process.env.FOCUSLAB_MAC_HELPER_ZIP ? path.resolve(process.env.FOCUSLAB_MAC_HELPER_ZIP) : path.join(root, 'release', 'FocusLab-Wallpaper-Helper-macOS.zip');
const windows = process.env.FOCUSLAB_WINDOWS_HELPER_ZIP
  ? path.resolve(process.env.FOCUSLAB_WINDOWS_HELPER_ZIP)
  : path.join(root, 'FocusLab-Wallpaper-Helper-Windows-x64.zip');
fs.mkdirSync(out, { recursive: true });
const entries = [];
if (fs.existsSync(mac)) {
  fs.copyFileSync(mac, path.join(out, 'FocusLab-Wallpaper-Helper-macOS.zip'));
  entries.push(['darwin', 'FocusLab-Wallpaper-Helper-macOS.zip']);
} else console.warn('Mac test package is absent; its download stays disabled. Build it on macOS or set FOCUSLAB_MAC_HELPER_ZIP.');
if (fs.existsSync(windows)) {
  fs.copyFileSync(windows, path.join(out, 'FocusLab-Wallpaper-Helper-Windows-x64.zip'));
  entries.push(['win32', 'FocusLab-Wallpaper-Helper-Windows-x64.zip']);
} else console.warn('Windows test package is absent; its download stays disabled. Set FOCUSLAB_WINDOWS_HELPER_ZIP to the downloaded Actions ZIP.');
if (!entries.length) throw new Error('No real helper ZIP is available. Prepare a Mac package or download the Windows Actions package first.');
const packages = Object.fromEntries(entries.map(([platform, name]) => {
  const bytes = fs.readFileSync(path.join(out, name));
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes.length < 1024) throw new Error(`Not a valid helper ZIP: ${name}`);
  return [platform, { name, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }];
}));
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ packages }, null, 2));
console.log(JSON.stringify({ directory: out, files: fs.readdirSync(out).map((name) => ({ name, bytes: fs.statSync(path.join(out, name)).size })) }, null, 2));
