# Palette geometry acceptance

Branch: `feat/desktop-helper-v1`. Source change: `src/components/BottomDock.tsx` only. The reported screenshot was inspected directly. The fixed 100 px slot is now transparent; its visible capsule hugs the swatches and stays centered. The scroll viewport has full 26 px content height and 5 px padding on both sides. Color inputs remain visually hidden; custom swatches use square dimensions and a circular border radius.

`npm test` passed 34/34. `npm run build` passed TypeScript and Vite with the existing chunk-size warning. Independent Chrome at 1920×1080, DPR 1 passed 215/215 assertions and saved 12 screenshots at 4× scale.

| Colors | Visible capsule width | Static/focused swatch | Hovered swatch | Left/right CSS padding | First/last swatch distance to capsule edge |
| --- | ---: | --- | --- | --- | --- |
| 2 | 48 px | 16×16 px | 20×20 px | 5 / 5 px | 6 / 6 px |
| 4 | 88 px | 16×16 px | 20×20 px | 5 / 5 px | 6 / 6 px |
| 5 | 90 px | 14×14 px | 17.5×17.5 px | 5 / 5 px | 6 / 6 px |
| 10 | 98 px | 14×14 px | 17.5×17.5 px | 5 / 5 px | 6 / 6 px |

Every swatch was measured in static, real pointer hover, and input-focus states. Ring expansion and CSS transform scale were included when checking every clipping ancestor and the viewport: maximum left/right/top/bottom overflow was **0 / 0 / 0 / 0 px**. Native input borders and swatch borders were 0. The invisible input's untransformed size was 1×1 px; it inherited the label's 1.25× scale on hover. Dense palettes retain their overlapping arrangement, with real pointer hit targets verified for all ten swatches. All supported colors fit; scrollWidth equaled clientWidth. Ten is the maximum supported palette size in the catalogue.

264 real next/previous clicks covered all 132 presets and returned to the starting preset. Including the four palette cases and the initial state, 269 samples showed **0 px left/top/width/height range** for all 12 Dock buttons, including previous, next, preset title, color count, random, image, parameters, favorite, reset, playback and fullscreen. The transparent outer slot remained exactly 100 px wide. The unchanged navigation evidence was reused for the final correction to the test's inherited input-scale measurement; both reports identify the same build assets.

The strict-port preview was restarted at 2026-12-25 17:18:31 +08:00, PID 56284, URL `http://127.0.0.1:4173/`. Dist was built at 17:17:33 +08:00. HTTP HTML/JS/CSS matched disk byte for byte: `index-qDLTFyg5.js`, SHA-256 `bc55a8cd37322563cf02bc35a4f0c4752e71ee6a1a7498302098729e5bca3744`; `index-DkQsPuzG.css`, SHA-256 `be1fddb01c760691a676be56d0026892de30c6cd7adc8456ac89f3ed4e6acfad`.

Ignored local artifacts: `.studio-runtime/palette-layout/report.json`, `report-navigation-baseline.json`, `summary.json`, `preview.json`, and `palette-{2,4,5,10}-{static,hover,focus}-zoom.png`. Repeatable script: `.studio-runtime/palette-acceptance.mjs`.

All port 47321 requests were blocked in the isolated headless browser. No real helper, native source, desktop wallpaper, main branch, Release or deployment was changed.
