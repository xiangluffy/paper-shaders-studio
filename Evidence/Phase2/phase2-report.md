# FocusLab Helper Phase 2 acceptance record

Branch `feat/desktop-helper-v1`; base `755a27f8e2cbbb7793e92d22c2f9b417cdf3ab3c`.
Integrated implementation `4dbea2ee384901c48b71cb04e6bce2cfe61a24d7`; Windows source `6a8fa5b8b64f2c79adf3423833e3fbceabe3020f`.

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
| Final ZIP after Keychain nonblocking fix | 397585 | `87ecf45343894461f335855c71318152092d79d38f6a68406428529275fbd353` |
| `release/FocusLab 壁纸小助手.app/Contents/MacOS/FocusLabHelper` | 1,099,776 | `84191727bd1f2b590536cf05f105c26259a795818a7a24d47597b99dc018593d` |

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

Final source run [51670626319](https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51670626319), head `6a8fa5b8b64f2c79adf3423833e3fbceabe3020f`, **succeeded**. Later branch changes affect only Mac/frontend/docs, not this Windows source/workflow.

Verified intermediate [51666581429](https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51666581429), head `5d11d97bca628f17d1ad4feba5a47c2409afcf4e`, succeeded: compile, DPAPI/file/state tests, actual HTTP host/origin/auth/PNA/version/revoke tests, published EXE self-test and actual C#→TypeScript status validation.

Final outer [artifact17801783401](https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51670626319/artifacts/17801783401) (`FocusLab-Wallpaper-Helper-Windows-x64`) is83704766 bytes. Actual inner `FocusLab-Wallpaper-Helper-Windows-x64.zip` is83938733 bytes, SHA `ddb3b2313e9fe48f048236a743425768e009b40900261c7187ac5647974877c2`. Different archives; sizes/hashes are not interchangeable. Downloaded and extracted contents:

| File | Bytes |
| --- | ---: |
| FocusLabHelper.exe | 201007639 |
| FocusLabHelper.pdb | 52688 |
| FocusLabHelper.staticwebassets.endpoints.json | 53 |
| INSTALL.txt | 1039 |
| RUNTIME.json | 763 |
| status-fixture.json | 322 |
| web.config | 481 |

Downloaded outer-container SHA is `3da8f7c4e206b83cee50a2c3de5e2c80432e8c6707e8e3288afe3e540614c9e9`; archive integrity check and actual inner extraction passed. The extracted status fixture also passed the current real TypeScript client locally.

Package is **self-contained x64**, not the earlier sub-2MB framework-dependent claim. Runtimeconfig includes .NETCore/WindowsDesktop/ASP.NET10.0.16 and requires no external shared framework. Including these runtimes avoids any SDK/ASP.NET installation on XZ-PC at the cost of about84MB ZIP. It is unsigned. Windows visible desktop/Explorer/Win+D/150%DPI/RTX decode and Chrome/Edge LNA remain Ace Phase3.

## Ace: no SDK or Git

1. Open final successful Actions run above, download Artifacts → `FocusLab-Wallpaper-Helper-Windows-x64`. Extract outer GitHub ZIP, then inner same-stem ZIP. Check inner hash using `Get-FileHash` against its `.sha256` file.
2. Double-click `FocusLabHelper.exe`; if SmartScreen appears, More info → Run anyway only after checking source. Test package is unsigned. Tray has manual controls, revoke-all and exit. `./FocusLabHelper.exe --register-wake` registers pure wake; `--unregister-wake` removes only this installation's URI; `--revoke` removes DPAPI pairings.
3. Download/extract source ZIP: `https://github.com/xiangluffy/paper-shaders-studio/archive/6a8fa5b8b64f2c79adf3423833e3fbceabe3020f.zip`. Use existing Node:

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

## Final browser downloads and review closure

Independent Chrome159 headless, 1920×1080/DPR1, used actual mouse input on the preview download buttons and saved both real archives before the final Mac Keychain fix. That run downloaded the then-current Mac candidate (396111 bytes, SHA `0115ffdcbaeb1be6ae68970225e85b9a61b68e559bc0777805463a81cc0e7fa2`) and the unchanged Windows package (83938733 bytes, SHA `ddb3b2313e9fe48f048236a743425768e009b40900261c7187ac5647974877c2`). The final Mac ZIP after the fix is the 397585-byte artifact listed above; its local `unzip -t`, codesign verification, and manifest/hash checks passed, but a post-fix browser click remains pending the next GUI window. This proves browser download for the earlier candidate, not Mac desktop playback or Windows native runtime. Repeat with `node scripts/verify-helper-downloads.mjs` against the running static preview after the final package is served.

The independent source rereview closed R01–R20, including final R14 increment at6a8fa5b. Its source review does not replace the pending Mac dynamic/menu/restore window or Ace system tests.

## Mac window 2: actual result

2026-12-25 approximately 13:30–13:38 Asia/Shanghai. The owner explicitly reopened the GUI window. I reread `desktop-window2-before.json` and `status-window2-before.json` before any action. Chrome loaded the local preview; the final app was launched from Finder and eventually listened on 127.0.0.1:47321 (PID8057), but repeated browser health requests timed out with zero response bytes. A `sample` stack captured the main thread blocked in `PairingStore.token(for:) → SecItemCopyMatching` while `HTTPConnection.consumeBody` synchronously waited on `finish(/health)`. The preview showed `helper_timeout`/“未检测到本机小助手”; no pairing, static write, dynamic operation, pause/resume/stop, menu revoke, re-pair or wake action was attempted after this failure. A direct read-only curl reproduced the same 3-second timeout. The exact helper PID was terminated and the preview/Finder test windows were closed. A fresh desktop snapshot then matched the saved window2-before JSON exactly: one display, URL match=true, optionsMatch=true, exact=true. Therefore every dynamic/menu item in window2 is **unmeasured due helper Keychain blocking**, and no desktop write occurred in this window.

### Keychain blocking fix and reproducible health check

`PairingStore.copyMatching` now performs Keychain reads on a utility queue with a 750 ms timeout; `token(for:)` and `origin(for:)` use it with `kSecUseAuthenticationUIFail`. On this Mac, the same compiled source and no-desktop `--serve --no-restore` diagnostic now returns immediately:

```text
HTTP/1.1 503 Error
{"error":{"code":"helper_error","message":"Keychain access failed (OSStatus -25308). ...","retryable":true},"ok":false}
```

This is a diagnosable Keychain/ACL state rather than a hung listener. Swift compile and `--self-test` pass, the app is re-signed ad-hoc, and the replacement ZIP is the SHA/size listed above. A fresh GUI window is required before claiming pairing or desktop playback; the prior window remains a recorded failure with exact restoration.
