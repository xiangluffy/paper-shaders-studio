# FocusLab Helper v1.1 · Phase 2 evidence

Branch: `feat/desktop-helper-v1`
Base: `755a27f8e2cbbb7793e92d22c2f9b417cdf3ab3c`
Implementation commit: `0301b628d792d994b754b7ddf451582256e2005b`; evidence update commit follows on the same branch.

## Shared protocol and browser client

- Contract: `protocol/focuslab-helper-v1.json` and `src/helperProtocol.ts`.
- Browser client uses only `http://127.0.0.1:47321`, origin localStorage token, 2.5 s visible-tab polling, revision ordering, explicit six-digit pairing, revocation, idempotency keys, topology revisions, bounded media uploads, operation polling/cancellation, and wake-only `focuslab-helper://wake`.
- `npm test` currently passes 29 tests, including protocol health/version checks, pairing/revocation, stale revision handling, upload MIME/size rejection, and the 132-preset baseline. `npm run build` passes.

## macOS helper

- `swiftc` compilation and `--self-test` pass on this Mac with only SDK deprecation warnings for legacy AVFoundation synchronous properties.
- `npm run package:mac-helper` produced `FocusLab 壁纸小助手.app` as a Universal 2 local ad-hoc signed bundle. It is not Developer ID signed or notarized.
- Local package SHA-256: `b56d61e41aff4c06051a3e98ead57b5dc4321dc8d1c8ac128279086a1b400137` for `FocusLabHelper-mac-universal2.zip` (323,954 bytes).
- Real desktop static/live switching, menu control, and restoration remain a local acceptance record to be completed on the development Mac; no mock result is claimed here.

## Windows helper and CI

- Source: `windows/FocusLabHelper/`, target `net10.0-windows`, framework-dependent x64 package for the installed .NET 10 Desktop Runtime. The helper has strict loopback host/origin validation, DPAPI pairing, media MIME/magic/size checks, display topology revision and idempotency handling, wake URI registration, manual control, and a rebuildable WorkerW/Progman host seam.
- Windows desktop, Explorer recovery, 4K hardware decode and DPI behavior remain Ace Phase 3 real-machine tests on XZ-PC; CI cannot provide GPU/Explorer evidence.
- Green Actions run: https://github.com/xiangluffy/paper-shaders-studio/actions/runs/51655535790
- Artifact: [FocusLabHelper-win-x64](https://api.github.com/repos/xiangluffy/paper-shaders-studio/actions/artifacts/17797100442/zip), 137,529-byte zip; SHA-256 `29348874875675c12a17f70b02d5be1f8d50a9c23cc35327adecddcefdde1457`.

## Security and scope checks

- No bearer token is written to source, logs, URLs, screenshots, or this report.
- The Phase 2 change does not deploy the site, publish a Release, or include generated app binaries in the repository.
