# Overlay entrance animation and centering

Branch: `feat/desktop-helper-v1`. Source changes are limited to `PresetDrawer.tsx` and `ImagePalettePopover.tsx`. Both now use `fixed inset-x-0 mx-auto` with their existing explicit widths, instead of `left-1/2 -translate-x-1/2`. Horizontal centering no longer depends on `transform`; the unchanged `helperGuideIn` keyframes still animate opacity 0→1 and translateY 4→0 px over 150 ms.

## Site audit

| Surface | Centering and animation | Finding |
| --- | --- | --- |
| PresetDrawer | Previously X translation plus `helperGuideIn` on the same element | Fixed with horizontal insets and auto margins. |
| ImagePalettePopover | Previously X translation plus `helperGuideIn` on the same element | Fixed with horizontal insets and auto margins. |
| ExportPopover | Absolute right anchor; `helperGuideIn` only moves vertically | No centering conflict. |
| ParamInspector | Fixed right anchor; `helperGuideIn` only moves vertically | No centering conflict. |
| HelperGuideModal | Outer flex layout centers the animated inner section | No centering conflict. |
| BottomDock | Tailwind composes X centering and HUD Y translation in one transform; transition only | No keyframe override. |
| BottomDock Toast | Ordinary centered flex child; no own transform/keyframes | No centering conflict. |
| Keyboard hints | Current implementation is a normal text row inside BottomDock, without a separate floating surface | No transform animation. |
| Helper hover card | Absolute right anchor, opacity transition | No centering conflict. |
| Helper controls / TopBar | Fixed edge anchors, HUD Y transition only | No X centering transform. |
| WallpaperStage loading/error label | Absolute X/Y centering, no transform animation | No keyframe override. |
| LUMEN toast | `toast-in` explicitly preserves translateX(-50%) in every keyframe | Centering preserved. |
| LUMEN success toast | `toast-success-pop` explicitly preserves translateX(-50%) in every keyframe | Centering preserved while scaling. |
| LUMEN modal | Flex backdrop centers the card; `card-in` animates the card | No preexisting X translation to override. |
| LUMEN progress/error overlay | Flex centering | No transform keyframe conflict. |
| LUMEN effects ring | Every `fx-ring` keyframe preserves translate(-50%,-50%) relative to the chosen point | Both axes preserved. |
| LUMEN boot indicator | Flex centering; shimmer changes background-position | No transform animation. |

The audit found five `helperGuideIn` users and two affected centering combinations. Other LUMEN hover/toggle/slider transforms are not floating centering chains. No additional source change was necessary.

`npm test` passed 34/34; `npm run build` passed TypeScript and Vite with the existing chunk-size warning. No native code, real helper, wallpaper, main branch, Release or deployment was changed.

## Real mount-time samples

The isolated headless Chrome recorded each mount with a MutationObserver, then real timers at nominal 0 / 40 / 100 / 250 ms. Animations were never rewound or replaced. DPR was 1. Both fixed surfaces were checked at 1920×1080 and 900×1080. HelperGuideModal, the right-anchored panels, Toast and the surrounding Dock were also sampled. All left-coordinate ranges were 0 px; every centered surface stayed exactly at its viewport midpoint. The right-anchored panels intentionally retain their right edge, rather than centering.

One initial 1920px ImagePalette run stalled at compositor animation time 16.697 ms while wall time reached 257.2 ms. Its horizontal position was still exact. The original run remains in `report-compositor-stall.json`. Only this case was retried after an actual click on the test page’s frontend pause button; it then passed all seven targeted checks. The other seven scenarios were reused from the same build. No native desktop control was sent.

| Surface / viewport width | Nominal ms | Actual ms | Left | Right | Width | Center | Center − viewport center | Opacity | Translate Y |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| PresetDrawer / 1920 | 0 | 0.0 | 570 | 1350 | 780 | 960 | 0 | 0 | 4 |
| PresetDrawer / 1920 | 40 | 58.6 | 570 | 1350 | 780 | 960 | 0 | 0.5328 | 1.8689 |
| PresetDrawer / 1920 | 100 | 115.4 | 570 | 1350 | 780 | 960 | 0 | 0.9566 | 0.1735 |
| PresetDrawer / 1920 | 250 | 267.4 | 570 | 1350 | 780 | 960 | 0 | 1 | 0 |
| ImagePalette (paused retry) / 1920 | 0 | 0.0 | 810 | 1110 | 300 | 960 | 0 | 0 | 4 |
| ImagePalette (paused retry) / 1920 | 40 | 46.8 | 810 | 1110 | 300 | 960 | 0 | 0.7883 | 0.847 |
| ImagePalette (paused retry) / 1920 | 100 | 105.5 | 810 | 1110 | 300 | 960 | 0 | 0.9937 | 0.0251 |
| ImagePalette (paused retry) / 1920 | 250 | 259.3 | 810 | 1110 | 300 | 960 | 0 | 1 | 0 |
| HelperGuideModal / 1920 | 0 | 0.0 | 700 | 1220 | 520 | 960 | 0 | 0 | 4 |
| HelperGuideModal / 1920 | 40 | 44.4 | 700 | 1220 | 520 | 960 | 0 | 0.5332 | 1.8673 |
| HelperGuideModal / 1920 | 100 | 104.5 | 700 | 1220 | 520 | 960 | 0 | 0.9567 | 0.1734 |
| HelperGuideModal / 1920 | 250 | 256.3 | 700 | 1220 | 520 | 960 | 0 | 1 | 0 |
| ExportPopover (right anchor) / 1920 | 0 | 0.0 | 1584 | 1900 | 316 | 1742 | 782 | 0 | 4 |
| ExportPopover (right anchor) / 1920 | 40 | 44.9 | 1584 | 1900 | 316 | 1742 | 782 | 0 | 4 |
| ExportPopover (right anchor) / 1920 | 100 | 104.6 | 1584 | 1900 | 316 | 1742 | 782 | 0.9566 | 0.1737 |
| ExportPopover (right anchor) / 1920 | 250 | 253.8 | 1584 | 1900 | 316 | 1742 | 782 | 1 | 0 |
| ParamInspector (right anchor) / 1920 | 0 | 0.0 | 1580 | 1900 | 320 | 1740 | 780 | 0 | 4 |
| ParamInspector (right anchor) / 1920 | 40 | 41.5 | 1580 | 1900 | 320 | 1740 | 780 | 0 | 4 |
| ParamInspector (right anchor) / 1920 | 100 | 102.7 | 1580 | 1900 | 320 | 1740 | 780 | 0.9566 | 0.1736 |
| ParamInspector (right anchor) / 1920 | 250 | 253.3 | 1580 | 1900 | 320 | 1740 | 780 | 1 | 0 |
| Favorite Toast / 1920 | 0 | 0.1 | 837.9922 | 1082.0078 | 244.0156 | 960 | 0 | 1 | 0 |
| Favorite Toast / 1920 | 40 | 42.9 | 837.9922 | 1082.0078 | 244.0156 | 960 | 0 | 1 | 0 |
| Favorite Toast / 1920 | 100 | 101.5 | 837.9922 | 1082.0078 | 244.0156 | 960 | 0 | 1 | 0 |
| Favorite Toast / 1920 | 250 | 251.8 | 837.9922 | 1082.0078 | 244.0156 | 960 | 0 | 1 | 0 |
| PresetDrawer / 900 | 0 | 0.0 | 60 | 840 | 780 | 450 | 0 | 0 | 4 |
| PresetDrawer / 900 | 40 | 51.4 | 60 | 840 | 780 | 450 | 0 | 0.5337 | 1.8653 |
| PresetDrawer / 900 | 100 | 111.6 | 60 | 840 | 780 | 450 | 0 | 0.9821 | 0.0716 |
| PresetDrawer / 900 | 250 | 261.3 | 60 | 840 | 780 | 450 | 0 | 1 | 0 |
| ImagePalette / 900 | 0 | 0.0 | 300 | 600 | 300 | 450 | 0 | 0 | 4 |
| ImagePalette / 900 | 40 | 42.3 | 300 | 600 | 300 | 450 | 0 | 0 | 4 |
| ImagePalette / 900 | 100 | 101.9 | 300 | 600 | 300 | 450 | 0 | 0.9567 | 0.1732 |
| ImagePalette / 900 | 250 | 252.1 | 300 | 600 | 300 | 450 | 0 | 1 | 0 |

All five `helperGuideIn` surfaces began at opacity 0 / translateY 4 px and finished at opacity 1 / translateY 0 in their accepted capture. Toast has no independent entrance animation; its opacity was 1 and transformY 0 throughout. Every captured Dock remained centered with a 0 px left range.

## Preview and artifacts

The strict-port preview at `http://127.0.0.1:4173/` was restarted as PID 59386 at 2026-12-25 17:27:33 +08:00. Dist was built at 2026-12-25T17:25:58.461552+08:00. Served HTML matched disk, and both asset responses matched byte for byte:

- `/assets/index-KVB4rhJS.js`: 1663585 bytes, SHA-256 `a5bccd2305075fc67b73eb895a6e0fa267a5695397ef68c70ccf5da0b386827c`.
- `/assets/index-D4Kx3gaN.css`: 38143 bytes, SHA-256 `ece3ba8ac65fd7e1462fa0b9ed5e4b047d41a3795ac120d12047622f4a597f4c`.

Ignored local evidence: `.studio-runtime/animation-centering/report-compositor-stall.json`, `retry-image.json`, `accepted-samples.json`, `preview.json`, `1920-drawer.png`, `1920-image-palette-paused-retry.png`, `900-drawer.png`, `900-image-palette.png`, plus Guide/Export/Param/Toast screenshots. Repeatable scripts: `.studio-runtime/animation-centering.mjs` and `.studio-runtime/animation-centering-retry-image.mjs`.
