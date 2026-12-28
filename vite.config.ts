import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { FFMPEG_INSTALL_HINTS, resolveBinary } from './scripts/resolve-ffmpeg.mjs';
import { getMacAppSupportDir } from './scripts/build-mac-helper.mjs';
import {
  applyMacosLiveWallpaper,
  applyMacosStaticWallpaper,
  controlMacosLiveWallpaper,
  getMacosWallpaperStatus,
  makeTimestampedFilename,
  pruneOldFiles,
} from './scripts/macos-wallpaper.mjs';

function resolveBoundPort(server: {
  httpServer?: { address(): string | { port: number } | null } | null;
  config: { server: { port?: number } };
}): number {
  const addr = server.httpServer?.address();
  if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
    return addr.port;
  }
  return server.config.server.port ?? 5173;
}

function isLocalOrigin(origin: string | undefined, port: number): boolean {
  if (!origin) return true;
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

function sendJsonResponse(res: ServerResponse, status: number, payload: unknown) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function streamRequestToFile(
  req: IncomingMessage,
  destPath: string,
  maxBytes: number
): Promise<number> {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      out.destroy();
      try {
        fs.rmSync(destPath, { force: true });
      } catch {
        // ignore
      }
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        fail(new Error('文件体积超出本地限制'));
        return;
      }
      if (!out.write(chunk)) {
        req.pause();
        out.once('drain', () => req.resume());
      }
    });

    req.on('error', (err) => fail(err));
    req.on('aborted', () => fail(new Error('上传已中断')));
    out.on('error', (err) => fail(err));

    req.on('end', () => {
      if (settled) return;
      out.end(() => {
        if (settled) return;
        settled = true;
        resolve(total);
      });
    });
  });
}

function readJsonBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('请求体过大'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('无效的 JSON 请求体'));
      }
    });
  });
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-studio-endpoints',
      configureServer(server) {
        server.middlewares.use('/studio-project.json', (_req, res) => {
          sendJsonResponse(res, 200, {
            name: 'paper-shaders-studio',
            root: fs.realpathSync(process.cwd()),
          });
        });

        // macOS native desktop wallpaper bridge (localhost-only; returns supported:false on non-macOS)
        server.middlewares.use('/api/macos-wallpaper/status', (req, res) => {
          const port = resolveBoundPort(server);
          if (req.method !== 'GET' || !isLocalOrigin(req.headers.origin, port)) {
            sendJsonResponse(res, 403, { error: 'Forbidden' });
            return;
          }
          void (async () => {
            try {
              const status = await getMacosWallpaperStatus();
              sendJsonResponse(res, 200, status);
            } catch (err) {
              sendJsonResponse(res, 500, {
                supported: false,
                platform: process.platform,
                error: err instanceof Error ? err.message : '无法读取 macOS 壁纸状态',
              });
            }
          })();
        });

        server.middlewares.use('/api/macos-wallpaper/static', (req, res) => {
          const port = resolveBoundPort(server);
          if (req.method !== 'POST' || !isLocalOrigin(req.headers.origin, port)) {
            sendJsonResponse(res, 403, { error: 'Forbidden' });
            return;
          }
          if (process.platform !== 'darwin') {
            sendJsonResponse(res, 501, {
              supported: false,
              error: '仅 macOS 支持一键设为系统静态壁纸',
            });
            return;
          }

          const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
          const target = urlObj.searchParams.get('target') || 'all';
          const keepLive = urlObj.searchParams.get('keepLive') === '1';

          const staticDir = path.join(getMacAppSupportDir(), 'static');
          fs.mkdirSync(staticDir, { recursive: true });
          const prefix = keepLive ? 'fallback' : 'static';
          const filePath = path.join(staticDir, makeTimestampedFilename(prefix, 'png'));

          void (async () => {
            try {
              const bytes = await streamRequestToFile(req, filePath, 80 * 1024 * 1024);
              if (bytes < 128) {
                fs.rmSync(filePath, { force: true });
                sendJsonResponse(res, 400, { error: '静态壁纸 PNG 数据为空' });
                return;
              }
              const result = await applyMacosStaticWallpaper({
                imagePath: filePath,
                target,
                keepLive,
              });
              pruneOldFiles(staticDir, prefix, 2);
              sendJsonResponse(res, 200, { ok: true, imagePath: filePath, ...result });
            } catch (err) {
              sendJsonResponse(res, 500, {
                error: err instanceof Error ? err.message : '设置 macOS 静态壁纸失败',
              });
            }
          })();
        });

        server.middlewares.use('/api/macos-wallpaper/live', (req, res) => {
          const port = resolveBoundPort(server);
          if (req.method !== 'POST' || !isLocalOrigin(req.headers.origin, port)) {
            sendJsonResponse(res, 403, { error: 'Forbidden' });
            return;
          }
          if (process.platform !== 'darwin') {
            sendJsonResponse(res, 501, {
              supported: false,
              error: '仅 macOS 支持一键设为系统动态壁纸',
            });
            return;
          }

          const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
          const target = urlObj.searchParams.get('target') || 'all';
          const resolution = urlObj.searchParams.get('resolution') === '1080p' ? '1080p' : '4k';
          const presetTitle = (urlObj.searchParams.get('presetTitle') || '').slice(0, 80);
          const studioUrl = urlObj.searchParams.get('studioUrl') || `http://127.0.0.1:${port}`;

          const liveDir = path.join(getMacAppSupportDir(), 'live');
          fs.mkdirSync(liveDir, { recursive: true });
          const filePath = path.join(liveDir, makeTimestampedFilename('live', 'mp4'));

          void (async () => {
            try {
              const bytes = await streamRequestToFile(req, filePath, 400 * 1024 * 1024);
              if (bytes < 1024) {
                fs.rmSync(filePath, { force: true });
                sendJsonResponse(res, 400, { error: '动态壁纸 MP4 数据为空' });
                return;
              }
              const result = await applyMacosLiveWallpaper({
                videoPath: filePath,
                target,
                resolution,
                presetTitle,
                studioUrl,
              });
              pruneOldFiles(liveDir, 'live', 2);
              sendJsonResponse(res, 200, { ok: true, videoPath: filePath, ...result });
            } catch (err) {
              sendJsonResponse(res, 500, {
                error: err instanceof Error ? err.message : '设置 macOS 动态壁纸失败',
              });
            }
          })();
        });

        server.middlewares.use('/api/macos-wallpaper/control', (req, res) => {
          const port = resolveBoundPort(server);
          if (req.method !== 'POST' || !isLocalOrigin(req.headers.origin, port)) {
            sendJsonResponse(res, 403, { error: 'Forbidden' });
            return;
          }
          if (process.platform !== 'darwin') {
            sendJsonResponse(res, 501, { supported: false, error: '仅 macOS 支持动态壁纸控制' });
            return;
          }
          void (async () => {
            try {
              const body = await readJsonBody(req);
              const action = typeof body.action === 'string' ? body.action : '';
              const result = await controlMacosLiveWallpaper(action);
              sendJsonResponse(res, 200, result);
            } catch (err) {
              sendJsonResponse(res, 500, {
                error: err instanceof Error ? err.message : '控制 macOS 动态壁纸失败',
              });
            }
          })();
        });

        // Local-only optional FFmpeg fallback: transcodes video to standard H.264 +faststart MP4.
        server.middlewares.use('/api/encode-mp4', (req, res) => {
          const port = resolveBoundPort(server);
          if (req.method !== 'POST' || !isLocalOrigin(req.headers.origin, port)) {
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }

          let responded = false;
          const sendText = (
            status: number,
            body: string,
            contentType = 'text/plain; charset=utf-8'
          ) => {
            if (responded || res.writableEnded) return;
            responded = true;
            res.statusCode = status;
            res.setHeader('Content-Type', contentType);
            res.end(body);
          };
          const sendJson = (status: number, payload: unknown) => {
            sendText(status, JSON.stringify(payload), 'application/json; charset=utf-8');
          };

          const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
          const reqFps = Math.max(24, Math.min(60, Number(urlObj.searchParams.get('fps')) || 30));
          const reqW = Number(urlObj.searchParams.get('width')) || 1920;
          const reqH = Number(urlObj.searchParams.get('height')) || 1080;
          const width = reqW === 3840 ? 3840 : 1920;
          const height = reqH === 2160 ? 2160 : 1080;

          const chunks: Buffer[] = [];
          let totalBytes = 0;
          const MAX_BYTES = 250 * 1024 * 1024;

          req.on('data', (chunk: Buffer) => {
            if (responded) return;
            totalBytes += chunk.length;
            if (totalBytes > MAX_BYTES) {
              sendJson(413, { error: 'PAYLOAD_TOO_LARGE', message: '请求体积超出限制 (250MB)' });
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });

          req.on('end', () => {
            if (responded || res.writableEnded) return;
            void (async () => {
              const ffmpegBin = await resolveBinary('ffmpeg');
              if (!ffmpegBin) {
                sendJson(501, {
                  error: 'FFMPEG_NOT_FOUND',
                  message:
                    '当前环境未检测到系统 ffmpeg（主力导出已支持浏览器原生 WebCodecs H.264 MP4；如需本地转码兜底，请先安装 ffmpeg）。',
                  installHints: FFMPEG_INSTALL_HINTS,
                });
                return;
              }

              const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-studio-mp4-'));
              const inputPath = path.join(tmpDir, 'input.bin');
              const outputPath = path.join(tmpDir, 'output.mp4');

              const cleanup = () => {
                try {
                  fs.rmSync(tmpDir, { recursive: true, force: true });
                } catch {
                  // ignore
                }
              };

              try {
                fs.writeFileSync(inputPath, Buffer.concat(chunks));
                const args = [
                  '-y',
                  '-i',
                  inputPath,
                  '-vf',
                  `scale=${width}:${height}:flags=lanczos`,
                  '-r',
                  String(reqFps),
                  '-c:v',
                  'libx264',
                  '-pix_fmt',
                  'yuv420p',
                  '-profile:v',
                  'high',
                  '-level:v',
                  width === 3840 ? '5.2' : '4.2',
                  '-colorspace',
                  'bt709',
                  '-color_primaries',
                  'bt709',
                  '-color_trc',
                  'bt709',
                  '-color_range',
                  'tv',
                  '-preset',
                  'fast',
                  '-crf',
                  width === 3840 ? '16' : '15',
                  '-movflags',
                  '+faststart',
                  '-an',
                  outputPath,
                ];

                const child = spawn(ffmpegBin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
                let stderr = '';
                child.stderr.on('data', (d: Buffer) => {
                  stderr += d.toString();
                });
                child.on('error', (err) => {
                  cleanup();
                  sendJson(500, {
                    error: 'FFMPEG_SPAWN_ERROR',
                    message: `ffmpeg 启动失败: ${err.message}`,
                  });
                });
                child.on('close', (code) => {
                  if (responded || res.writableEnded) {
                    cleanup();
                    return;
                  }
                  if (code !== 0 || !fs.existsSync(outputPath)) {
                    cleanup();
                    sendJson(500, {
                      error: 'FFMPEG_ENCODE_FAILED',
                      message: `ffmpeg 转码失败 (code ${code}): ${stderr.slice(-300)}`,
                    });
                    return;
                  }
                  const mp4 = fs.readFileSync(outputPath);
                  cleanup();
                  responded = true;
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'video/mp4');
                  res.setHeader('Content-Length', String(mp4.length));
                  res.end(mp4);
                });
              } catch (err) {
                cleanup();
                sendJson(500, {
                  error: 'ENCODE_ERROR',
                  message: err instanceof Error ? err.message : 'encode error',
                });
              }
            })();
          });
        });

        if (process.env.PAPER_VERIFY !== '1') return;
        // Development verification only, exact local origin, restricted filenames and directory.
        server.middlewares.use('/__evidence__', (req, res) => {
          const port = resolveBoundPort(server);
          if (
            req.method !== 'POST' ||
            !isLocalOrigin(req.headers.origin, port) ||
            !/^\/[a-zA-Z0-9_.-]+$/.test(req.url ?? '')
          ) {
            res.statusCode = 403;
            res.end();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          req.on('data', (chunk) => {
            size += chunk.length;
            if (size > 150 * 1024 * 1024) req.destroy();
            else chunks.push(chunk);
          });
          req.on('end', () => {
            const dir = path.resolve('Evidence/validated');
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, req.url!.slice(1)), Buffer.concat(chunks));
            res.end('saved');
          });
        });
      },
    },
  ],
  server: {
    port: 5173,
    strictPort: false,
    host: '127.0.0.1',
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'lucide-react',
      'three',
      '@react-three/fiber',
      '@shadergradient/react',
      '@paper-design/shaders-react',
      'mp4-muxer',
    ],
  },
});
