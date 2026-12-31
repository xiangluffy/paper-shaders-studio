import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ensureMacWallpaperHelper } from '../scripts/build-mac-helper.mjs';
import {
  getMacosWallpaperStatus,
  makeTimestampedFilename,
  pruneOldFiles,
  resolveTargetDisplays,
} from '../scripts/macos-wallpaper.mjs';
import {
  UNSUPPORTED_MAC_STATUS,
  buildDisplayTargetOptions,
  getHelperDownloadUrl,
  shouldShowLaunchAtLoginToggle,
  shouldShowMacWallpaperTab,
  type MacDisplayInfo,
  type MacWallpaperStatus,
} from '../src/utils/macosWallpaper';

test('non-macOS platforms gracefully disable helper build and status', async () => {
  const winHelper = ensureMacWallpaperHelper({ platform: 'win32' });
  assert.equal(winHelper.supported, false);

  const linuxHelper = ensureMacWallpaperHelper({ platform: 'linux' });
  assert.equal(linuxHelper.supported, false);

  const winStatus = await getMacosWallpaperStatus({ platform: 'win32' });
  assert.equal(winStatus.supported, false);
  assert.equal(winStatus.platform, 'win32');
  assert.deepEqual(winStatus.displays, []);
  assert.equal(winStatus.live, null);

  const linuxStatus = await getMacosWallpaperStatus({ platform: 'linux' });
  assert.equal(linuxStatus.supported, false);
  assert.equal(linuxStatus.platform, 'linux');
});

test('resolveTargetDisplays handles all, main, specific displayId, and unknown fallback', () => {
  const displays: MacDisplayInfo[] = [
    { id: '1', name: 'Built-in Retina', width: 3024, height: 1964, scale: 2, isMain: true },
    { id: '2', name: 'Studio Display', width: 5120, height: 2880, scale: 2, isMain: false },
  ];

  assert.equal(resolveTargetDisplays(displays, 'all').length, 2);
  assert.deepEqual(
    resolveTargetDisplays(displays, 'main').map((d) => d.id),
    ['1']
  );
  assert.deepEqual(
    resolveTargetDisplays(displays, '2').map((d) => d.id),
    ['2']
  );
  // Unknown display ID falls back cleanly to main display
  assert.deepEqual(
    resolveTargetDisplays(displays, '999').map((d) => d.id),
    ['1']
  );
  assert.deepEqual(resolveTargetDisplays([], 'all'), []);
});

test('unique timestamped filenames and pruneOldFiles retain only newest N files', () => {
  const a = makeTimestampedFilename('static', 'png', 1700000000001);
  const b = makeTimestampedFilename('static', 'png', 1700000000002);
  assert.notEqual(a, b);
  assert.match(a, /^static-1700000000001-[a-z0-9]+\.png$/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-mac-prune-'));
  try {
    const names = [
      'static-1000-aaaa.png',
      'static-2000-bbbb.png',
      'static-3000-cccc.png',
      'static-4000-dddd.png',
      'fallback-1000-zzzz.png', // different prefix must NOT be touched
    ];
    names.forEach((name, idx) => {
      const p = path.join(tmpDir, name);
      fs.writeFileSync(p, `file-${idx}`);
      const t = new Date(1700000000000 + idx * 1000);
      fs.utimesSync(p, t, t);
    });

    const removed = pruneOldFiles(tmpDir, 'static', 2);
    assert.equal(removed.length, 2);
    const remaining = fs.readdirSync(tmpDir).sort();
    assert.deepEqual(remaining, [
      'fallback-1000-zzzz.png',
      'static-3000-cccc.png',
      'static-4000-dddd.png',
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('UI hides macOS tab on non-macOS and formats display targets cleanly', () => {
  assert.equal(shouldShowMacWallpaperTab(null), false);
  assert.equal(shouldShowMacWallpaperTab(UNSUPPORTED_MAC_STATUS), false);

  const macSupported: MacWallpaperStatus = {
    supported: true,
    platform: 'darwin',
    displays: [{ id: '1', name: 'Kuycon P32K', width: 3840, height: 2160, scale: 2, isMain: true }],
    live: null,
  };
  assert.equal(shouldShowMacWallpaperTab(macSupported), true);

  // Single screen shows display name cleanly without redundant all/main choices
  assert.deepEqual(buildDisplayTargetOptions(macSupported.displays), [
    { value: 'all', label: 'Kuycon P32K' },
  ]);

  // Multi-screen offers all, main, plus each individual display
  const multi = buildDisplayTargetOptions([
    { id: '1', name: 'MacBook Pro', width: 3024, height: 1964, scale: 2, isMain: true },
    { id: '2', name: 'Studio Display', width: 5120, height: 2880, scale: 2, isMain: false },
  ]);
  assert.deepEqual(multi, [
    { value: 'all', label: '全部显示器' },
    { value: 'main', label: '主显示器' },
    { value: '1', label: 'MacBook Pro' },
    { value: '2', label: 'Studio Display' },
  ]);
  assert.equal(getHelperDownloadUrl('darwin'), '/downloads/FocusLab-Wallpaper-Helper-macOS.zip');
  assert.equal(getHelperDownloadUrl('win32'), '/downloads/FocusLab-Wallpaper-Helper-Windows-x64.zip');
  assert.equal(getHelperDownloadUrl('linux'), null);
});

test('helper downloads stay same-origin on the production domain', () => {
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { hostname: 'focuslab.cv' },
  });
  try {
    assert.equal(getHelperDownloadUrl('darwin'), '/downloads/FocusLab-Wallpaper-Helper-macOS.zip');
    assert.equal(getHelperDownloadUrl('win32'), '/downloads/FocusLab-Wallpaper-Helper-Windows-x64.zip');
  } finally {
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    else delete (globalThis as { location?: unknown }).location;
  }
});

test('helper download environment overrides remain supported', () => {
  assert.equal(
    getHelperDownloadUrl('darwin', { VITE_HELPER_MAC_URL: 'https://downloads.example.test/mac.zip' }),
    'https://downloads.example.test/mac.zip',
  );
  assert.equal(
    getHelperDownloadUrl('win32', { VITE_FOCUSLAB_WINDOWS_HELPER_URL: 'https://downloads.example.test/windows.zip' }),
    'https://downloads.example.test/windows.zip',
  );
  assert.equal(
    getHelperDownloadUrl('darwin', { VITE_HELPER_MAC_URL: '  ' }),
    '/downloads/FocusLab-Wallpaper-Helper-macOS.zip',
  );
});

test('launch-at-login toggle is shown only for connected helpers declaring launchAtLoginSupported', () => {
  const baseConnected: MacWallpaperStatus = {
    supported: true,
    platform: 'darwin',
    version: '1.1.0',
    availability: 'available',
    paired: true,
    displays: [],
    live: null,
  };

  // Legacy v1.0.0 helper or Windows helper omitting launchAtLoginSupported hides the toggle
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, version: '1.0.0' }), false);
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, platform: 'win32', version: '1.0.0' }), false);
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, launchAtLoginSupported: false }), false);

  // Unpaired / unavailable helper hides the toggle
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, paired: false, availability: 'unpaired', launchAtLoginSupported: true }), false);
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, availability: 'unavailable', launchAtLoginSupported: true }), false);

  // v1.1.0 connected helper with launchAtLoginSupported: true shows the toggle (including app_translocated disabled state)
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, launchAtLoginSupported: true, launchAtLogin: false, launchAtLoginBlockedReason: null }), true);
  assert.equal(shouldShowLaunchAtLoginToggle({ ...baseConnected, launchAtLoginSupported: true, launchAtLogin: false, launchAtLoginBlockedReason: 'app_translocated' }), true);
});
