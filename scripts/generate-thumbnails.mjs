import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public', 'thumbnails');
const WIDTH = 512;
const HEIGHT = 288;

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error('未找到可用的 Chrome / Chromium 浏览器，请通过环境变量 CHROME_PATH 指定路径。');
}

function getFreePort(startPort) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      if (startPort < 65000) resolve(getFreePort(startPort + 1));
      else reject(new Error('无法找到空闲端口'));
    });
    srv.listen(startPort, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : startPort;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return resp;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`等待服务就绪超时：${url}`);
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'Browser evaluate error'
      );
    }
    return res.result?.value;
  }
}

async function main() {
  const chromeBin = findChromeBinary();
  const vitePort = await getFreePort(5179);
  const cdpPort = await getFreePort(9340);
  const baseUrl = `http://127.0.0.1:${vitePort}`;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-thumbs-cdp-'));

  const viteProc = spawn(
    process.execPath,
    [
      path.join(ROOT, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      String(vitePort),
      '--strictPort',
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let chromeProc = null;
  let cdp = null;

  try {
    await waitForHttp(`${baseUrl}/studio-project.json`);

    const chromeArgs = [
      '--headless=new',
      '--disable-gpu-sandbox',
      '--ignore-gpu-blocklist',
      '--enable-unsafe-swiftshader',
      '--window-size=960,640',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      `${baseUrl}/?capture-thumbnails=1`,
    ];
    if (process.platform === 'darwin') {
      chromeArgs.push('--use-gl=angle', '--use-angle=metal');
    }

    chromeProc = spawn(chromeBin, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });

    const targetsResp = await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`, 20000);
    const targets = await targetsResp.json();
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!pageTarget) throw new Error('未找到 Chrome 页面调试目标');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    cdp = new CDPClient(ws);
    await cdp.send('Runtime.enable');

    // Wait for capture runner module to mount
    for (let i = 0; i < 60; i++) {
      const ready = await cdp.eval(`Boolean(window.__THUMBNAIL_CAPTURE__?.ready)`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 200));
    }

    const presets = await cdp.eval(`window.__THUMBNAIL_CAPTURE__.listPresets()`);
    if (!Array.isArray(presets) || presets.length === 0) {
      throw new Error('未能读取预设列表');
    }

    console.log(`Rendering ${presets.length} offline 16:9 thumbnails (${WIDTH}x${HEIGHT})...`);

    const validIds = new Set(presets.map((p) => p.id));
    let totalBytes = 0;
    const failures = [];
    const perEngine = {};

    for (let i = 0; i < presets.length; i++) {
      const p = presets[i];
      try {
        const res = await cdp.eval(
          `window.__THUMBNAIL_CAPTURE__.renderPreset(${JSON.stringify(p.id)}, ${WIDTH}, ${HEIGHT})`
        );
        if (!res || !res.dataUrl || res.width !== WIDTH || res.height !== HEIGHT) {
          throw new Error(`Invalid dimensions or empty output`);
        }
        if (res.mean < 0.4 || res.std < 0.8 || res.litRatio < 0.002) {
          throw new Error(`Blank or flat frame (mean=${res.mean}, std=${res.std}, lit=${res.litRatio})`);
        }
        const comma = res.dataUrl.indexOf(',');
        const buf = Buffer.from(res.dataUrl.slice(comma + 1), 'base64');
        const outPath = path.join(OUT_DIR, `${p.id}.webp`);
        fs.writeFileSync(outPath, buf);
        totalBytes += buf.length;
        perEngine[p.engine] = (perEngine[p.engine] || 0) + 1;

        if ((i + 1) % 20 === 0 || i + 1 === presets.length) {
          console.log(
            `  [${String(i + 1).padStart(3, '0')}/${presets.length}] ${p.id} (${(buf.length / 1024).toFixed(1)} KB, mean=${res.mean}, std=${res.std})`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`  FAILED ${p.id}: ${msg}`);
        failures.push({ id: p.id, error: msg });
      }
    }

    // Remove any stale thumbnails from removed presets (e.g. legacy rain-*.webp)
    let removedStale = 0;
    for (const file of fs.readdirSync(OUT_DIR)) {
      if (!file.endsWith('.webp')) continue;
      const id = file.slice(0, -5);
      if (!validIds.has(id)) {
        fs.rmSync(path.join(OUT_DIR, file), { force: true });
        removedStale++;
      }
    }

    const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
    const avgKb = ((totalBytes / Math.max(1, presets.length - failures.length)) / 1024).toFixed(1);

    console.log('\nThumbnail generation summary:');
    console.log(`  Generated:  ${presets.length - failures.length} / ${presets.length}`);
    console.log(`  By engine:  ${JSON.stringify(perEngine)}`);
    console.log(`  Failures:   ${failures.length}`);
    console.log(`  Stale del:  ${removedStale}`);
    console.log(`  Total size: ${totalMb} MB (avg ${avgKb} KB/file)`);
    console.log(`  Output dir: public/thumbnails/`);

    if (failures.length > 0) {
      console.error('Some thumbnails failed:', JSON.stringify(failures, null, 2));
      process.exitCode = 1;
    }
  } finally {
    try { cdp?.ws?.close(); } catch {}
    chromeProc?.kill('SIGTERM');
    viteProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
