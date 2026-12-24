# FocusLab Helper Phase 2 acceptance record

Branch `feat/desktop-helper-v1`; base `755a27f8e2cbbb7793e92d22c2f9b417cdf3ab3c`.
Integrated implementation `4dbea2ee384901c48b71cb04e6bce2cfe61a24d7`; Windows source `0e60e2d93847efdd74be209ac0b3fc6d73d4edd5`.

**Acceptance remains in progress.** Window 1 ended with the original desktop restored. Final dynamic playback, menu revoke-all and final dual-package browser downloads still require the next agreed GUI window; CI does not replace them.

## Repeatable checks

- `npm test`: 33/33, including 132 presets, independent favorite snapshots, custom 3–60 s export, resets and cancellation races. `npm run build`: passed, existing large-chunk warning only.
- Universal2 Swift compile and no-desktop self-test passed. Real 1080p/4K H.264 bytes were copied to the actual `.part` upload directory and validated with AVFoundation. Success and malformed-ftyp decoder rejection left no typed validation aliases. MIME/magic checks remain strict.
- Independent headless Chrome 159, 1920×1080, DPR1: 38 preset/palette/favorite/modified/reset/parameter-state samples. Previous/next left/top max-minus-min are all **0 CSS px**. Drawer had 132 thumbnail cards and no large hover preview. Full data: `dock-layout.json`.
- R01–R20 implementation/evidence/boundaries: `review-disposition.md`.

## Mac artifacts

App: `release/FocusLab 壁纸小助手.app`. ZIP: `release/FocusLab-Wallpaper-Helper-macOS.zip`.

| Object | Bytes | SHA-256 |
| --- | ---: | --- |
| Final ZIP | 396111 | `0115ffdcbaeb1be6ae68970225e85b9a61b68e559bc0777805463a81cc0e7fa2` |
| Universal Mach-O inside app | 1098944 | `b044549bb762bf90c10594bacf688c5bed5fee6fd3242ca885c92cd529ba2503` |
| App directory sum of file bytes | 1103022 | directory; no single-file SHA |

`codesign --verify --strict --all-architectures` passed. Actual signature: **ad-hoc**, TeamIdentifier **not set**, not Developer ID signed and not notarized. Bundle includes `focuslab-helper` URL type, media import types, executable, resources and INSTALL. Mach-O string scan found zero personal absolute paths.

First use: move app to Applications and try opening it; if the developer cannot be verified, use System Settings → Privacy & Security → Open Anyway. This test package is not notarized; allow it only after checking its source. No quarantine removal or global Gatekeeper change was executed.

## Mac window 1: actual observations

2026-12-25 approximately 04:51–05:00 Asia/Shanghai. Mac Studio M1 Max, macOS27.0.1 build26A434, Chrome159.0.8154.113, one Kuycon P32K, physical3840×2160/scale2/UI1920×1080.

| Check | Result |
| --- | --- |
| Production preview | `npm run build` and `npm run preview -- --host 127.0.0.1`, `http://127.0.0.1:4173/`; independent47321, no Vite private API. |
| First pairing | Earlier authorized Chrome session discovered helper, native Allow revealed six-digit code, browser paired and rendered the actual target. No token captured. |
| Browser download | Clicked Download Mac, accepted Chrome Save panel. Saved ZIP matched served bytes/SHA: 361056 bytes, `6588a40c031f8862e1c6e763b9ee9ec5f54bb3343de1080895b5780a4c0c5275`. This pre-playback-fix candidate is distinct from the final ZIP above. Missing Windows package was honestly disabled. |
| Downloaded app restart | Unzipped and double-clicked full app in Finder; new process bound127.0.0.1:47321. Chrome reload returned connected using retained browser/Keychain pairing. This one upgrade succeeded; no universal Gatekeeper/ACL claim. |
| Static1080p | Browser really applied1920×1080 PNG and displayed native completion. |
| Static4K | Browser applied3840×2160 PNG; independent NSWorkspace read confirmed actual desktop URL changed to helper PNG. |
| Dynamic1080p | Failed with “A playable H.264 video is required”; **not a playback pass**. Identical bytes were unplayable/zero tracks as `.part`, playable/one track as `.mp4`. Fixed afterward with typed private hard link and real regression. Final GUI playback pending. |
| Restoration | Saved exact original per-screen URL and archived native options before writes. Stopped/exited exact helper process and restored them. Immediate in-process verification was stale; fresh independent before/after comparison then returned displayCount1, urlMatch=true, optionsMatch=true. No dynamic layer remained; test tab closed before deadline. |

Pending Mac: final package download/start,1080p+4K mounted playback/advancing time, pause/resume/stop, hot switch, browser closed while playing, menu synchronization/revoke/restart/re-pair, native port conflict and wake checks. GUI stays paused until a new window is agreed.

Independent port-conflict regression subsequently passed without a GUI window: a test process exclusively bound127.0.0.1:47321; the final helper emitted `port_in_use` with that exact PID/process name, never restored media or created its menu, and exited. A fresh desktop snapshot remained identical to the original. Native startup now restores its model only after NWListener reports ready. Read-only `--diagnose --origin http://127.0.0.1:4173` uses the same Keychain bearer authentication and prints status/playback diagnostics without the token.

## Windows Actions

Final source run [51667929537](https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51667929537), head `0e60e2d93847efdd74be209ac0b3fc6d73d4edd5`, **succeeded**. Later branch changes affect only Mac/frontend/docs, not this Windows source/workflow.

Verified intermediate [51666581429](https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51666581429), head `5d11d97bca628f17d1ad4feba5a47c2409afcf4e`, succeeded: compile, DPAPI/file/state tests, actual HTTP host/origin/auth/PNA/version/revoke tests, published EXE self-test and actual C#→TypeScript status validation.

Final outer [artifact17801826259](https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51667929537/artifacts/17801826259) (`FocusLab-Wallpaper-Helper-Windows-x64`) is83713382 bytes. Actual inner `FocusLab-Wallpaper-Helper-Windows-x64.zip` is83951605 bytes, SHA `4ce9653f19398fd8a24095395b9f5acba3620474e0e645c56a4b3da501c6c038`. Different archives; sizes/hashes are not interchangeable. Downloaded and extracted contents:

| File | Bytes |
| --- | ---: |
| FocusLabHelper.exe | 200999447 |
| FocusLabHelper.pdb | 50380 |
| FocusLabHelper.staticwebassets.endpoints.json | 53 |
| INSTALL.txt | 1039 |
| RUNTIME.json | 763 |
| status-fixture.json | 324 |
| web.config | 481 |

Downloaded outer-container SHA is `df94ef6b5de4a1c4640fbac70adc1d2117bdc5d41590cb8262f80f0c14146a2b`; archive integrity check and actual inner extraction passed. The extracted status fixture also passed the current real TypeScript client locally.

Package is **self-contained x64**, not the earlier sub-2MB framework-dependent claim. Runtimeconfig includes .NETCore/WindowsDesktop/ASP.NET10.0.16 and requires no external shared framework. Including these runtimes avoids any SDK/ASP.NET installation on XZ-PC at the cost of about84MB ZIP. It is unsigned. Windows visible desktop/Explorer/Win+D/150%DPI/RTX decode and Chrome/Edge LNA remain Ace Phase3.

## Ace: no SDK or Git

1. Open final successful Actions run above, download Artifacts → `FocusLab-Wallpaper-Helper-Windows-x64`. Extract outer GitHub ZIP, then inner same-stem ZIP. Check inner hash using `Get-FileHash` against its `.sha256` file.
2. Double-click `FocusLabHelper.exe`; if SmartScreen appears, More info → Run anyway only after checking source. Test package is unsigned. Tray has manual controls, revoke-all and exit. `./FocusLabHelper.exe --register-wake` registers pure wake; `--unregister-wake` removes only this installation's URI; `--revoke` removes DPAPI pairings.
3. Download/extract source ZIP: `https://github.com/xiangluffy/paper-shaders-studio/archive/4dbea2ee384901c48b71cb04e6bce2cfe61a24d7.zip`. Use existing Node:

```powershell
npm ci
$env:FOCUSLAB_WINDOWS_HELPER_ZIP = 'C:\path\to\FocusLab-Wallpaper-Helper-Windows-x64.zip'
npm run prepare:helper-downloads
npm run build
npm run preview -- --host 127.0.0.1
```

Open `http://127.0.0.1:4173/` on Windows itself. Each machine's localhost is its own helper. Windows-only package preparation works without a Mac build; absent Mac download stays disabled. Mac prepares both using its package script plus the exact Windows Actions ZIP.

Download constants: `VITE_HELPER_MAC_URL` / `VITE_HELPER_WIN_URL`, template `.env.example`. Ignored `public/helper-downloads/` provides real local ZIPs and size/SHA manifest. Unpublished Releases defaults stay disabled until explicit `VITE_HELPER_DOWNLOADS_PUBLISHED=true`; GET errors are visible, with no CORS HEAD dependency. No Release is published this round.

## Privacy and scope

No main merge, Release/pre-release, deployment, pack:share run, Obsidian write or private design publication. Tracked-source scan found no personal absolute path/credential pattern. Tokens never enter URLs/public logs/evidence/screenshots. Original wallpaper URL/restoration files remain ignored locally; only comparison outcomes are public.
