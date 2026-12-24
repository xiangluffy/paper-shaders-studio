import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Separate headless profile: no input is sent to the user's open browser.
const chrome = process.env.CHROME_PATH || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome');
const base = process.env.FOCUSLAB_PREVIEW_URL || 'http://127.0.0.1:4173/';
const work = await fs.mkdtemp(path.join(os.tmpdir(), 'focuslab-download-check-'));
const downloads = path.join(work, 'downloads'); await fs.mkdir(downloads);
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${path.join(work, 'profile')}`, 'about:blank'], { stdio: 'ignore' });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
try {
  let port;
  for (let n = 0; n < 100; n++) {
    try { port = Number((await fs.readFile(path.join(work, 'profile', 'DevToolsActivePort'), 'utf8')).split('\n')[0]); if (port) break; } catch { }
    await delay(100);
  }
  if (!port) throw Error('Headless Chrome failed to start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let next = 0; const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const value = JSON.parse(data), item = pending.get(value.id);
    if (item) { pending.delete(value.id); clearTimeout(item.timer); value.error ? item.reject(Error(value.error.message)) : item.resolve(value.result); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next, timer = setTimeout(() => { pending.delete(id); reject(Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async expression => {
    for (let n = 0; n < 200; n++) { if (await evaluate(expression)) return; await delay(100); }
    throw Error(`Timed out: ${expression}`);
  };
  const clickText = async (tag, text) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 500 }); await delay(350);
    const expression = `(()=>{const e=[...document.querySelectorAll(${JSON.stringify(tag)})].find(e=>e.textContent.trim()===${JSON.stringify(text)}||e.getAttribute('aria-label')===${JSON.stringify(text)});if(!e)return null;e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,disabled:e.disabled}})()`;
    await until(`Boolean(${expression})`); const rect = await evaluate(expression);
    if (rect.disabled) throw Error(`Disabled download control: ${text}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await delay(150);
  };
  await send('Page.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base });
  await until(`Boolean(document.querySelector('[data-testid="export-trigger"]'))`);
  await clickText('button', '壁纸与导出');
  await clickText('summary', '下载壁纸小助手（Mac / Windows）');
  const manifest = await (await fetch(new URL('/helper-downloads/manifest.json', base))).json();
  const rows = [];
  for (const [platform, label] of [['darwin', '下载 Mac'], ['win32', '下载 Windows']]) {
    const expected = manifest.packages[platform]; if (!expected) throw Error(`Missing real package: ${platform}`);
    await clickText('button', label);
    const filename = path.join(downloads, expected.name);
    let bytes;
    for (let n = 0; n < 600; n++) {
      try { const current = await fs.readFile(filename); if (current.length === expected.bytes) { bytes = current; break; } } catch { }
      await delay(100);
    }
    if (!bytes) throw Error(`Browser did not finish ${expected.name}`);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== expected.sha256 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw Error(`Browser download hash mismatch: ${expected.name}`);
    rows.push({ platform, name: expected.name, bytes: bytes.length, sha256 });
  }
  const output = path.resolve(process.env.FOCUSLAB_DOWNLOAD_REPORT || '.studio-runtime/helper-download-browser.json');
  await fs.mkdir(path.dirname(output), { recursive: true }); await fs.writeFile(output, JSON.stringify({ ok: true, browser: 'Chrome headless, independent temporary profile', rows }, null, 2));
  console.log(JSON.stringify({ ok: true, rows, downloadedDirectory: downloads, report: output }));
  if (process.env.FOCUSLAB_KEEP_DOWNLOADS !== '1') await fs.rm(downloads, { recursive: true, force: true });
} finally {
  socket?.close(); browser.kill('SIGTERM');
  await delay(300);
  if (process.env.FOCUSLAB_KEEP_DOWNLOADS !== '1') await fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
