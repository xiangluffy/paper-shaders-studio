import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(ROOT, 'macos', 'WallpaperHelper.swift');
const release = path.join(ROOT, 'release');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'focuslab-helper-'));
const appName = 'FocusLab 壁纸小助手.app';
const app = path.join(release, appName);
const macosDir = path.join(app, 'Contents', 'MacOS');
const resourcesDir = path.join(app, 'Contents', 'Resources');

if (process.platform !== 'darwin') {
  console.error('FocusLab 壁纸小助手只能在 macOS 上构建。');
  process.exitCode = 1;
} else {
  fs.rmSync(app, { recursive: true, force: true });
  fs.mkdirSync(macosDir, { recursive: true });
  fs.mkdirSync(resourcesDir, { recursive: true });
  const arm = path.join(work, 'helper-arm64');
  const intel = path.join(work, 'helper-x86_64');
  const common = ['-Osize', '-framework', 'AppKit', '-framework', 'AVFoundation', '-framework', 'CoreMedia', '-framework', 'CoreVideo', '-framework', 'CoreGraphics', '-framework', 'Network'];
  for (const [arch, output] of [['arm64', arm], ['x86_64', intel]]) {
    execFileSync('/usr/bin/swiftc', [...common, '-target', `${arch}-apple-macosx13.0`, source, '-o', output], { stdio: 'inherit' });
  }
  const binary = path.join(macosDir, 'FocusLabHelper');
  execFileSync('/usr/bin/lipo', ['-create', arm, intel, '-output', binary], { stdio: 'inherit' });
  execFileSync('/usr/bin/strip', ['-x', binary], { stdio: 'inherit' });
  fs.chmodSync(binary, 0o755);
  const info = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleDisplayName</key><string>FocusLab 壁纸小助手</string>
<key>CFBundleExecutable</key><string>FocusLabHelper</string>
<key>CFBundleIdentifier</key><string>cv.focuslab.helper</string>
<key>CFBundleName</key><string>FocusLab 壁纸小助手</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.1.0</string>
<key>CFBundleVersion</key><string>1.1.0</string>
<key>LSUIElement</key><true/>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>FocusLab Helper Wake</string><key>CFBundleURLSchemes</key><array><string>focuslab-helper</string></array></dict></array>
<key>CFBundleDocumentTypes</key><array><dict><key>CFBundleTypeName</key><string>Wallpaper media</string><key>CFBundleTypeRole</key><string>Viewer</string><key>LSItemContentTypes</key><array><string>public.png</string><string>public.mpeg-4</string></array></dict></array>
</dict></plist>`;
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), info);
  fs.writeFileSync(path.join(resourcesDir, 'INSTALL.txt'), `FocusLab 壁纸小助手\n\n首次使用（macOS 15）：将小助手移到“应用程序”并尝试打开；若提示开发者无法验证，请到“系统设置 → 隐私与安全性 → 仍要打开”，按提示确认。\n本测试包使用本地 ad-hoc 签名，未公证，请仅在确认下载来源后放行。\n打开此 App 后，在网页的“设为壁纸”卡片中连接并配对；在弹出的本机确认窗口点击“允许”，无需输入配对码。助手只监听 127.0.0.1:47321，网页令牌不会写入 URL 或日志，并仅保存在当前用户私有 pairing.json（目录 0700、文件 0600）。\n`);
  execFileSync('/usr/bin/codesign', ['--sign', '-', '--force', '--deep', '--timestamp=none', app], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--all-architectures', app], { stdio: 'inherit' });
  fs.mkdirSync(release, { recursive: true });
  const archive = path.join(release, 'FocusLab-Wallpaper-Helper-macOS.zip');
  try { fs.unlinkSync(archive); } catch {}
  execFileSync('/usr/bin/zip', ['-qry', archive, appName], { cwd: release, stdio: 'inherit' });
  const hash = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  fs.writeFileSync(`${archive}.sha256`, `${hash}  ${path.basename(archive)}\n`);
  console.log(JSON.stringify({ app, archive, bytes: fs.statSync(archive).size, sha256: hash, signature: 'ad-hoc (not notarized)' }, null, 2));
}
