# Phase 1 thumbnail and hover-preview evidence

## Scope

- Four engines remain: Paper 96, LUMEN 18, Gradient 12, cosmos 6.
- The removed rain engine has no preset, renderer, UI entry, or source shader. Legacy `rain-*` localStorage records are discarded during load while valid records remain.
- Evidence uses relative project paths only; no media samples, credentials, or personal paths are included.

## Thumbnail generation and validation

Command: `npm run generate:thumbnails`

Result: 132/132 generated; by engine `paper:96`, `lumen:18`, `gradient:12`, `cosmos:6`; failures 0; stale files removed 0.

Additional checks:

- `public/thumbnails/` contains exactly 132 `.webp` files.
- Preset IDs and thumbnail basenames have no missing or extra IDs.
- `file public/thumbnails/*.webp` reports Web/P RIFF for all 132 files.
- `sips -g pixelWidth -g pixelHeight` reports `512x288` for all 132 files.
- Zero zero-byte files.

## Headless Chrome behavior checks

A real headless Chrome session against the local Vite server (`127.0.0.1`) exercised the following:

- Quick drawer `全部 132`: all 132 cards and all 132 images loaded; broken image count 0.
- Hovered first card: preview popover rectangle `left=537.56`, `right=894.44`, `top=214.14`, `bottom=476.48` in viewport `1440x757`; all edges stayed within viewport; preview image natural width was 512.
- Saved a favorite: persisted recipe contained a `data:image/webp;base64,...` thumbnail; the favorites drawer rendered the snapshot as a loaded image.
- Injected legacy `rain-tokyo-neon` preset/favorite records and reloaded: active preset fell back to `paper-meshgradient-default`; rain state and rain favorite were removed; valid favorite remained.
- Runtime audit: zero unhandled exceptions, zero console error events, and zero non-local network requests.
- Paper, LUMEN, Gradient, and cosmos engine switches reached their expected stage; LUMEN iframe became ready after its normal startup delay.

## Static checks

- `npm test`: 22 tests passed.
- `npm run build`: passed (`tsc --noEmit` and Vite production build).
- `git diff --check`: clean.
- Sensitive path and credential scan over tracked and publishable files found no `/Users/`, home-directory, private-key, or token markers.
- `.gitignore` continues to ignore `DESIGN_PLAN.md`, `Evidence/`, `dist/`, local runtime files, and share archives. This Phase 1 report is force-added explicitly as review evidence.

Deployment was not run. `npm run pack:share` was not run.
