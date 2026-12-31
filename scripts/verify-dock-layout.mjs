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
    const row = await evaluate(`(()=>{const rect=id=>{const r=document.querySelector('[data-testid="'+id+'"]').getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height}};const swatches=[...document.querySelectorAll('[data-testid="palette-swatch"]')].map(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,round:Math.abs(r.width-r.height)<0.5}});const sc=document.querySelector('[data-testid="palette-scroll"]')?.getBoundingClientRect();const clipped=sc?[...document.querySelectorAll('[data-testid="palette-swatch"]')].some(el=>{const r=el.getBoundingClientRect();return r.top<sc.top-0.5||r.bottom>sc.bottom+0.5}):false;return {preset:document.querySelector('[data-wallpaper-stage]')?.getAttribute('data-wallpaper-stage'),title:document.querySelector('[data-testid="dock-preset"]')?.textContent,colors:document.querySelector('[aria-label="当前配色数量"]')?.textContent,prev:rect('dock-prev'),next:rect('dock-next'),swatchCount:swatches.length,allRound:swatches.every(s=>s.round),clipped}})()`);
    if (!row.allRound || row.clipped) throw new Error(`Swatch clip/shape regression at ${label}: ${JSON.stringify(row)}`);
    rows.push({ label, ...row });
  };
  const choose = async (id) => {
    if (!await evaluate(`Boolean(document.querySelector('[aria-label="预设快选抽屉"]'))`)) await click('[data-testid="dock-preset"]');
    await until(`Boolean(document.querySelector('[aria-label="预设快选抽屉"]'))`);
    const isStatic = id.startsWith('static-');
    if (isStatic) {
      await click('[data-testid="drawer-primary-tab-static"]');
    } else {
      await click('[data-testid="drawer-primary-tab-dynamic"]');
      await click('[data-testid="drawer-engine-filter-all"]');
    }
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

  // Verify two-level PresetDrawer covers all 132 dynamic + 2 static = 134 presets with no hover popup regression
  await click('[data-testid="dock-preset"]');
  await until(`Boolean(document.querySelector('[data-testid="preset-card"] img'))`);
  await click('[data-testid="drawer-primary-tab-dynamic"]');
  await click('[data-testid="drawer-engine-filter-all"]');
  await until(`document.querySelectorAll('[data-testid="preset-card"] img').length===132`);
  const thumb = await evaluate(`(()=>{const e=document.querySelector('[data-testid="preset-card"] img');const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await mouse(thumb.x, thumb.y); await delay(800);
  const dynamicCheck = await evaluate(`({dynamicImages:document.querySelectorAll('[data-testid="preset-card"] img').length,hasSecondaryBar:Boolean(document.querySelector('[data-testid="drawer-secondary-bar"]')),largePreview:Boolean(document.querySelector('[aria-label*="大图"]') || document.querySelector('[data-testid="preset-preview-popover"]')),hasSnapshot:JSON.parse(localStorage.getItem('paper-shaders-studio:v2')||'{}').favorites?.length===0})`);
  await click('[data-testid="drawer-primary-tab-static"]');
  await until(`document.querySelectorAll('[data-testid="preset-card"] img').length===2`);
  const staticCheck = await evaluate(`({staticImages:document.querySelectorAll('[data-testid="preset-card"] img').length,hasSecondaryBar:Boolean(document.querySelector('[data-testid="drawer-secondary-bar"]'))})`);
  const hoverCheck = { ...dynamicCheck, ...staticCheck, totalImages: dynamicCheck.dynamicImages + staticCheck.staticImages };
  if (hoverCheck.largePreview || hoverCheck.dynamicImages !== 132 || hoverCheck.staticImages !== 2 || hoverCheck.totalImages !== 134 || !dynamicCheck.hasSecondaryBar || staticCheck.hasSecondaryBar) {
    throw new Error(`Drawer regression: ${JSON.stringify(hoverCheck)}`);
  }

  // Also verify static dock mode cycles strictly within static 1/2 <-> 2/2 with 0px drift
  await click('[data-testid="preset-card"][data-preset-id="static-dream-funk-oled"]');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await until(`!document.querySelector('[aria-label="预设快选抽屉"]')`);
  const staticRows = [];
  for (const step of ['static-1', 'static-next-2', 'static-wrap-1']) {
    await mouse(600, 500);
    await delay(250);
    const snap = await evaluate(`(()=>{const rect=id=>{const r=document.querySelector('[data-testid="'+id+'"]').getBoundingClientRect();return {left:r.left,top:r.top}};return {preset:document.querySelector('[data-wallpaper-stage]')?.getAttribute('data-wallpaper-stage'),counter:document.querySelector('[data-testid="top-bar-counter"]')?.textContent?.replace(/\\s+/g,' ').trim(),prev:rect('dock-prev'),next:rect('dock-next')}})()`);
    staticRows.push({ step, ...snap });
    if (step !== 'static-wrap-1') await click('[data-testid="dock-next"]');
  }
  if (staticRows[0].counter !== '1/2' || staticRows[1].counter !== '2/2' || staticRows[2].counter !== '1/2') {
    throw new Error(`Static cycle regression: ${JSON.stringify(staticRows)}`);
  }
  const spreadList = (list, button, key) => Math.max(...list.map((row) => row[button][key])) - Math.min(...list.map((row) => row[button][key]));
  const ranges = {
    prevLeft: spreadList(rows, 'prev', 'left'),
    prevTop: spreadList(rows, 'prev', 'top'),
    nextLeft: spreadList(rows, 'next', 'left'),
    nextTop: spreadList(rows, 'next', 'top'),
    staticPrevLeft: spreadList(staticRows, 'prev', 'left'),
    staticNextLeft: spreadList(staticRows, 'next', 'left'),
  };
  if (Object.values(ranges).some((range) => range > 0.5)) throw new Error(`Dock moved: ${JSON.stringify(ranges)}`);
  const report = { ok: true, viewport: { width: 1920, height: 1080, dpr: 1 }, ranges, hoverCheck, rows, staticRows };
  const out = path.resolve(process.env.FOCUSLAB_DOCK_REPORT || '.studio-runtime/phase2-dock-layout.json');
  await fs.mkdir(path.dirname(out), { recursive: true }); await fs.writeFile(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, viewport: report.viewport, ranges, samples: rows.length, staticSamples: staticRows.length, hoverCheck, report: out }));
} finally {
  socket?.close(); browser.kill('SIGTERM');
  await delay(250);
  await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
