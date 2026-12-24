import path from 'node:path';
import { spawn } from 'node:child_process';

const viteBin = path.resolve('node_modules/vite/bin/vite.js');
const port = process.env.PAPER_VERIFY_PORT || '5174';

const child = spawn(
  process.execPath,
  [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      PAPER_VERIFY: '1',
    },
  }
);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig);
  });
}

child.on('exit', (code, signal) => {
  if (signal) process.exit(1);
  process.exit(code ?? 0);
});
