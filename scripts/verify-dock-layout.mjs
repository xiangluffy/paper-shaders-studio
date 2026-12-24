import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// A separate headless Chrome profile never sends input to the user's browser.
const chrome = process.env.CHROME_PATH || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome');
const base = process.env.FOCUSLAB_PREVIEW_URL || 'http://127.0.0.1:4173/';
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'focuslab-dock-check-'));
const browser = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
try {
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); if (port) break; } catch { }
    if (browser.exitCode !== null) throw new Error('Headless Chrome exited before exposing its test endpoint.');
    await delay(100);
  }
  if (!port) throw new Error('Headless Chrome did not become ready.');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id); pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message)); else entry.resolve(message.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ': ' + result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  const until = async (expression) => { for (let n = 0; n < 160; n++) { if (await evaluate(expression)) return; await delay(100); } throw new Error(`Timed out: ${expression}`); };
  const mouse = async (x, y, type = 'mouseMoved') => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
  const click = async (selector) => {
    await mouse(600, 500);
    await delay(350);
    await until(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);
    await delay(400);
    const rect = await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    if (process.env.FOCUSLAB_DOCK_DEBUG) console.log(selector, rect, await evaluate(`document.elementFromPoint(${rect.x},${rect.y})?.outerHTML.slice(0,500)`));
    await mouse(rect.x, rect.y); await mouse(rect.x, rect.y, 'mousePressed'); await mouse(rect.x, rect.y, 'mouseReleased');
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base });
  await until(`Boolean(document.querySelector('[data-testid="dock-prev"]'))`);
  const rows = [];
  const measure = async (label) => {
    await mouse(600, 500);
    await delay(350);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const row = await evaluate(`(()=>{const rect=id=>{const r=document.querySelector('[data-testid="'+id+'"]').getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height}};return {preset:document.querySelector('[data-wallpaper-stage]')?.getAttribute('data-wallpaper-stage'),title:document.querySelector('[data-testid="dock-preset"]')?.textContent,colors:document.querySelector('[aria-label="当前配色数量"]')?.textContent,prev:rect('dock-prev'),next:rect('dock-next')}})()`);
    rows.push({ label, ...row });
  };
  const choose = async (id) => {
    if (!await evaluate(`Boolean(document.querySelector('[aria-label="预设快选抽屉"]'))`)) await click('[data-testid="dock-preset"]');
    await until(`Boolean(document.querySelector('[aria-label="预设快选抽屉"]'))`);
    await evaluate(`(()=>{const t=[...document.querySelectorAll('[role="tab"]')].find(e=>e.textContent.trim().startsWith('全部'));t?.click()})()`);
    await click(`[data-testid="preset-card"][data-preset-id="${id}"]`);
    await until(`document.querySelector('[data-wallpaper-stage]')?.getAttribute('data-wallpaper-stage') === ${JSON.stringify(id)}`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await until(`!document.querySelector('[aria-label="预设快选抽屉"]')`);
  };
  for (const id of ['paper-meshgradient-default', 'paper-dotgrid-tree-line', 'paper-gemsmoke-fluorescent', 'paper-spiral-default', 'cosmos-aurora-midnight', 'gradient-aurora-sphere']) {
    await choose(id); await measure(id);
    await click('[data-testid="dock-next"]'); await measure(id + ':next');
    await click('[data-testid="dock-prev"]'); await measure(id + ':previous');
  }
  await choose('paper-meshgradient-default');
  for (let n = 0; n < 12; n++) {
    await measure(`palette:${n}`);
    const enabled = await evaluate(`!document.querySelector('[aria-label="增加配色数量"]').disabled`);
    if (!enabled) break; await click('[aria-label="增加配色数量"]');
  }
  for (let n = 0; n < 12; n++) {
    const enabled = await evaluate(`!document.querySelector('[aria-label="减少配色数量"]').disabled`);
    if (!enabled) break; await click('[aria-label="减少配色数量"]'); await measure(`palette-down:${n}`);
  }
  await click('[aria-label="加入收藏"]'); await measure('favorited');
  await until(`Boolean(document.querySelector('[aria-label="取消收藏"]'))`);
  await click('[aria-label="取消收藏"]'); await measure('unfavorited');
  await click('[title="调试当前引擎的真实开源参数"]'); await measure('parameters-open');
  await click('[aria-label="关闭参数面板"]');
  await click('[title^="按当前"][title$="随机配色 (R)"]'); await measure('modified');
  await click('[aria-label="恢复默认设置"]'); await measure('reset-default');
  await click('[data-testid="dock-preset"]');
  await until(`Boolean(document.querySelector('[data-testid="preset-card"] img'))`);
  await evaluate(`(()=>{const t=[...document.querySelectorAll('[role="tab"]')].find(e=>e.textContent.trim().startsWith('全部'));t.click()})()`);
  await until(`document.querySelectorAll('[data-testid="preset-card"] img').length===132`);
  const thumb = await evaluate(`(()=>{const e=document.querySelector('[data-testid="preset-card"] img');const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await mouse(thumb.x, thumb.y); await delay(800);
  const hoverCheck = await evaluate(`({images:document.querySelectorAll('[data-testid="preset-card"] img').length,largePreview:Boolean(document.querySelector('[aria-label*="大图"]') || document.querySelector('[data-testid="preset-preview-popover"]')),hasSnapshot:JSON.parse(localStorage.getItem('paper-shaders-studio:v2')||'{}').favorites?.length===0})`);
  if (hoverCheck.largePreview || hoverCheck.images !== 132) throw new Error(`Drawer regression: ${JSON.stringify(hoverCheck)}`);
  const spread = (button, key) => Math.max(...rows.map((row) => row[button][key])) - Math.min(...rows.map((row) => row[button][key]));
  const ranges = { prevLeft: spread('prev', 'left'), prevTop: spread('prev', 'top'), nextLeft: spread('next', 'left'), nextTop: spread('next', 'top') };
  if (Object.values(ranges).some((range) => range > 0.5)) throw new Error(`Dock moved: ${JSON.stringify(ranges)}`);
  const report = { ok: true, viewport: { width: 1920, height: 1080, dpr: 1 }, ranges, hoverCheck, rows };
  const out = path.resolve(process.env.FOCUSLAB_DOCK_REPORT || '.studio-runtime/phase2-dock-layout.json');
  await fs.mkdir(path.dirname(out), { recursive: true }); await fs.writeFile(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, viewport: report.viewport, ranges, samples: rows.length, report: out }));
} finally {
  socket?.close(); browser.kill('SIGTERM');
  await delay(250);
  await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
