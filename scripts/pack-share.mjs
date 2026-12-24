import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const TOP_DIR = 'paper-shaders-studio';
const MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;

const WHITELIST_ROOT_FILES = [
  'index.html',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'tailwind.config.js',
  'postcss.config.js',
  'start.command',
  'start.bat',
  '.gitignore',
  'README.md',
  'AGENTS.md',
  'THIRD_PARTY_NOTICES.md',
  'DESIGN_PLAN_V2.md',
  'design-preview.png',
];

const WHITELIST_DIRS = ['src', 'public', 'tests', 'scripts', 'macos', 'windows', 'protocol', '.github'];

const REQUIRED_PATHS = [
  ...WHITELIST_ROOT_FILES,
  'src/App.tsx',
  'src/data/presets.ts',
  'src/data/paramSchemas.ts',
  'src/utils/exporter.ts',
  'src/utils/storage.ts',
  'src/utils/imagePalette.ts',
  'src/utils/macosWallpaper.ts',
  'src/helperClient.ts',
  'src/helperProtocol.ts',
  'src/utils/thumbnails.ts',
  'src/utils/popoverPosition.ts',
  'src/shaders/webgl2Runner.ts',
  'src/shaders/cosmosShaders.ts',
  'src/components/NativeWebGL2View.tsx',
  'src/components/PresetPreviewPopover.tsx',
  'src/components/ImagePalettePopover.tsx',
  'macos/WallpaperHelper.swift',
  'windows/FocusLabHelper/FocusLabHelper.csproj',
  'windows/FocusLabHelper/Program.cs',
  'protocol/focuslab-helper-v1.json',
  'public/lumen/index.html',
  'public/lumen/js/studio-bridge.js',
  'public/THIRD_PARTY_NOTICES.md',
  'scripts/launch.mjs',
  'scripts/run-tests.mjs',
  'scripts/verify-serve.mjs',
  'scripts/resolve-ffmpeg.mjs',
  'scripts/generate-thumbnails.mjs',
  'scripts/build-mac-helper.mjs',
  'scripts/macos-wallpaper.mjs',
  'scripts/package-mac-helper.mjs',
  'scripts/pack-share.mjs',
  'tests/core.test.ts',
  'tests/thumbnailsAndPopover.test.ts',
  'tests/macosWallpaper.test.ts',
];

const BLOCKED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  '.studio-runtime',
  'Evidence',
  'release',
  '__MACOSX',
  '.git',
]);

const BLOCKED_FILE_NAMES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'Desktop.ini',
  'DESIGN_PLAN.md',
]);

const BLOCKED_EXTENSIONS = new Set(['.mp4', '.webm', '.zip', '.log']);

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.txt',
  '.html', '.css', '.svg', '.command', '.bat', '.yml', '.yaml', '.swift',
]);

// Build personal path patterns dynamically so this script's check doesn't false-trigger itself.
const PERSONAL_PATH_PATTERNS = [
  new RegExp(['/', 'Users', '/'].join('')),
  new RegExp(['C:', '\\\\', 'Users', '\\\\'].join(''), 'i'),
];

function isBlockedFile(relPath) {
  const base = path.basename(relPath);
  if (BLOCKED_FILE_NAMES.has(base)) return true;
  if (base.startsWith('._')) return true;
  const ext = path.extname(base).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) return true;
  const segments = relPath.split('/');
  if (segments.some((s) => BLOCKED_DIR_NAMES.has(s))) return true;
  if (segments[0] === 'macos' && ext !== '.swift') return true;
  return false;
}

function collectDirFiles(dirRel, out) {
  const absDir = path.join(ROOT, dirRel);
  if (!fs.existsSync(absDir)) return;
  const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  for (const entry of entries) {
    const childRel = `${dirRel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (BLOCKED_DIR_NAMES.has(entry.name)) continue;
      collectDirFiles(childRel, out);
    } else if (entry.isFile()) {
      if (isBlockedFile(childRel)) continue;
      out.push(childRel);
    }
  }
}

function isTextFile(relPath) {
  const base = path.basename(relPath);
  if (base === '.gitignore' || base.toUpperCase().includes('LICENSE') || base.toUpperCase().includes('NOTICE')) {
    return true;
  }
  return TEXT_EXTENSIONS.has(path.extname(base).toLowerCase());
}

// Standard CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const item of entries) {
    const nameBuf = Buffer.from(item.zipName, 'utf8');
    const raw = item.data;
    const crc = crc32(raw);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const { dosTime, dosDate } = toDosTimeDate(item.mtime);

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // general purpose bit flag (UTF-8)
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // version made by: Unix (3) + 2.0
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((item.mode << 16) >>> 0, 38); // Unix permissions
    centralHeader.writeUInt32LE(offset, 42); // relative local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version || '2.0.0';

  // 1. Validate required files exist + >= 132 offline thumbnails present
  const missing = REQUIRED_PATHS.filter((rel) => !fs.existsSync(path.join(ROOT, rel)));
  if (missing.length > 0) {
    console.error('Missing required files for share package:\n - ' + missing.join('\n - '));
    process.exit(1);
  }
  const thumbDir = path.join(ROOT, 'public', 'thumbnails');
  const thumbCount = fs.existsSync(thumbDir)
    ? fs.readdirSync(thumbDir).filter((f) => f.endsWith('.webp')).length
    : 0;
  if (thumbCount < 132) {
    console.error(`Expected at least 132 thumbnails in public/thumbnails/, found ${thumbCount}. Run npm run generate:thumbnails first.`);
    process.exit(1);
  }

  // 2. Collect strict whitelist files
  const relFiles = [];
  for (const rootFile of WHITELIST_ROOT_FILES) {
    if (!isBlockedFile(rootFile) && fs.existsSync(path.join(ROOT, rootFile))) {
      relFiles.push(rootFile);
    }
  }
  for (const dirRel of WHITELIST_DIRS) {
    collectDirFiles(dirRel, relFiles);
  }

  const uniqueFiles = [...new Set(relFiles)].sort((a, b) => a.localeCompare(b));

  // 3. Scan for personal paths & enforce uncompressed size budget
  let totalUncompressed = 0;
  const leaks = [];
  const zipEntries = [];

  for (const rel of uniqueFiles) {
    const abs = path.join(ROOT, rel);
    const stat = fs.statSync(abs);
    const data = fs.readFileSync(abs);
    totalUncompressed += data.length;

    if (rel !== 'scripts/pack-share.mjs' && isTextFile(rel)) {
      const content = data.toString('utf8');
      for (const pat of PERSONAL_PATH_PATTERNS) {
        if (pat.test(content)) {
          leaks.push(`${rel} matched ${pat}`);
        }
      }
    }

    const mode = rel === 'start.command' ? 0o100755 : 0o100644;
    zipEntries.push({
      zipName: `${TOP_DIR}/${rel}`,
      data,
      mtime: stat.mtime,
      mode,
    });
  }

  if (leaks.length > 0) {
    console.error('Personal absolute path leak detected! Aborting pack:\n - ' + leaks.join('\n - '));
    process.exit(1);
  }

  if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
    console.error(
      `Uncompressed payload (${(totalUncompressed / 1024 / 1024).toFixed(2)} MB) exceeds 25 MB limit.`
    );
    process.exit(1);
  }

  // 4. Write deterministic share zip
  const releaseDir = path.join(ROOT, 'release');
  fs.mkdirSync(releaseDir, { recursive: true });
  const zipFileName = `paper-shaders-studio-v${version}.zip`;
  const zipPath = path.join(releaseDir, zipFileName);

  const zipBuf = buildZip(zipEntries);
  fs.writeFileSync(zipPath, zipBuf);

  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');

  console.log('Share package built successfully:');
  console.log(`  Output:       ${zipPath}`);
  console.log(`  Files:        ${zipEntries.length}`);
  console.log(`  Uncompressed: ${(totalUncompressed / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  Compressed:   ${(zipBuf.length / 1024 / 1024).toFixed(2)} MB (${zipBuf.length} bytes)`);
  console.log(`  SHA-256:      ${sha256}`);
}

main();
