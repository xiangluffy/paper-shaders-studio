import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PROJECT_ROOT = fs.realpathSync(process.cwd());
const RUNTIME_DIR = path.join(PROJECT_ROOT, '.studio-runtime');
const LOG_PATH = path.join(RUNTIME_DIR, 'server.log');
const VITE_BIN = path.join(PROJECT_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (!(major > 20 || (major === 20 && minor >= 19))) {
    console.error(`需要 Node.js >= 20.19.0，当前版本：v${process.versions.node}`);
    process.exit(1);
  }
}

function normalizePathForCompare(p) {
  let resolved = p;
  try {
    resolved = fs.realpathSync(p);
  } catch {
    resolved = path.resolve(p);
  }
  return process.platform === 'win32' || process.platform === 'darwin'
    ? resolved.toLowerCase()
    : resolved;
}

function fetchJson(url, timeoutMs = 800) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve(null);
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => resolve(false));
    srv.listen({ host: '127.0.0.1', port }, () => {
      srv.close(() => resolve(true));
    });
  });
}

function openBrowser(url) {
  console.log(`本地地址：${url}`);
  if (process.env.PAPER_NO_OPEN === '1') return;

  let cmd;
  let args;
  if (process.platform === 'darwin') {
    cmd = '/usr/bin/open';
    args = [url];
  } else if (process.platform === 'win32') {
    cmd = 'cmd.exe';
    args = ['/c', 'start', '', url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }

  try {
    const opener = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    opener.unref();
  } catch {
    console.log(`请手动在浏览器打开：${url}`);
  }
}

async function findRunningInstance() {
  if (process.env.PAPER_PORT) return null;
  const targetRoot = normalizePathForCompare(PROJECT_ROOT);
  for (let port = 5173; port <= 5183; port++) {
    const info = await fetchJson(`http://127.0.0.1:${port}/studio-project.json`, 600);
    if (
      info &&
      info.name === 'paper-shaders-studio' &&
      typeof info.root === 'string' &&
      normalizePathForCompare(info.root) === targetRoot
    ) {
      return port;
    }
  }
  return null;
}

async function pickFreePort() {
  const startPort = Number(process.env.PAPER_PORT) || 5173;
  for (let port = startPort; port <= startPort + 20; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`端口 ${startPort}–${startPort + 20} 均被占用，请释放一个端口后重试。`);
}

async function main() {
  checkNodeVersion();

  if (!fs.existsSync(VITE_BIN)) {
    console.error('未找到本地依赖（node_modules/vite）。请先运行 npm ci 或 npm install。');
    process.exit(1);
  }

  const existingPort = await findRunningInstance();
  if (existingPort !== null) {
    console.log(`检测到本项目已在端口 ${existingPort} 运行，直接复用现有服务。`);
    openBrowser(`http://127.0.0.1:${existingPort}`);
    process.exit(0);
  }

  const port = await pickFreePort();
  const url = `http://127.0.0.1:${port}`;
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  const logStream = fs.createWriteStream(LOG_PATH, { flags: 'w' });

  console.log('Paper Shaders Studio V2 · 正在启动本地开发服务…');
  console.log(`日志文件：${LOG_PATH}`);
  console.log('提示：按 Ctrl+C 或关闭此终端窗口即可停止服务。');

  const child = spawn(
    process.execPath,
    [VITE_BIN, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    }
  );

  child.stdout.pipe(logStream);
  child.stderr.pipe(logStream);

  let exited = false;
  let exitCode = 0;
  child.on('exit', (code) => {
    exited = true;
    exitCode = code ?? 0;
    logStream.end();
  });

  const shutdown = (sig) => {
    if (!exited && !child.killed) {
      try {
        child.kill(sig);
      } catch {
        // ignore
      }
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  // Poll until Vite responds on /studio-project.json
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (exited) break;
    const info = await fetchJson(`${url}/studio-project.json`, 600);
    if (info && info.name === 'paper-shaders-studio') {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  if (!ready) {
    shutdown('SIGTERM');
    console.error('本地服务启动失败或超时，日志如下：');
    try {
      console.error(fs.readFileSync(LOG_PATH, 'utf8'));
    } catch {
      // ignore
    }
    process.exit(exitCode || 1);
  }

  openBrowser(url);

  await new Promise((resolve) => {
    if (exited) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
  });

  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
