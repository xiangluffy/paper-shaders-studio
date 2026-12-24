# AGENTS.md — Paper Shaders Studio V2 开发与接续指南

面向使用 **Cursor / Claude Code / Codex / Antigravity / VS Code** 接续开发本项目的开发者与 AI Agent。

## 1. 项目定位与技术栈
- **定位**：极简纯前端、100% 本地离线运行的 WebGL 动态壁纸预览器 + 16:9 单向无感循环标准 H.264 MP4 / 4K PNG 导出工具（零后端、零数据库、零登录、零外部 CDN 请求）。
- **技术栈**：Vite 6 + React 18.3 + TypeScript 5.9 + Tailwind CSS 3.4 + WebCodecs + `mp4-muxer@5.2.2`。
- **Node 要求**：`>= 20.19.0`。`package.json` 中的 `overrides.rollup` 指向官方 `@rollup/wasm-node`，保证在 macOS Hardened Runtime、Windows ARM64 与 Linux 上免编译稳定打包。

## 2. 四大 WebGL 引擎与关键约束
1. **Paper Shaders (`@paper-design/shaders-react@0.0.84`，96 套预设，23 种组件)**
   - 纯旋转周期材质（`Waves`、`DotGrid`、`FlutedGlass`）：在实时预览和导出中通过 `u_rotation` 执行 `0° → 360°` 单向连续旋转。
   - 图像驱动材质（`Heatmap`、`FlutedGlass`、`Water`）：**必须**使用 `buildProceduralTextureUri()` 生成的内联 SVG Data URI，严禁引入外部图片 URL（防止离线失败和 Canvas CORS 污染导致导出崩溃）。
   - 所有组件必须传递 `webGlContextAttributes: { preserveDrawingBuffer: true, ... }`。
2. **LUMEN Shaders (`public/lumen/`，18 套预设 = 9 种模式 × 2 氛围)**
   - 纯原生 WebGL2 静态副本，通过同源全屏 `<iframe src="/lumen/index.html?embed=1">` 挂载，由 `public/lumen/js/studio-bridge.js` 桥接预设切换、2–4 色槽映射、速度/暂停、参数双向同步与确定性 `renderAt(phase)`。
   - `public/lumen/index.html` 已清除外网字体与统计脚本，请勿重新引入外链。
3. **ShaderGradient (`@shadergradient/react@2.4.20`，12 套预设)**
   - **锁定版本**：`react@18.3.1` + `@react-three/fiber@8.18.0` + `three@0.169.0` + `three-stdlib@2.36.1` + `camera-controls@2.10.1`。不要随意升级 React 19 / R3F 9 / Three 新大版本，否则会破坏上游 shader chunk 别名与 peer 依赖。
   - 必须保持 `lightType="3d"`（本地 3D 光照，避免远程 HDR 请求）与 `preserveDrawingBuffer: true`。
4. **深空极光 (`cosmos`，`src/shaders/cosmosShaders.ts`，6 套预设)**
   - 纯原生 WebGL2 OLED 暗室家族，含体积北极光帷幕（3 套）、3D 视差星海穿梭（1 套）、猎户座体积星云（1 套）与奇点引力光环（1 套）；所有相位项基于 `u_phase ∈ [0, 1)` 数学周期闭合，导出采用 `shader-native-loop` 单向零接缝。

## 3. V2 核心文件地图
| 路径 | 职责 |
| --- | --- |
| `src/data/presets.ts` | 132 套预设定义（Paper 96 / LUMEN 18 / Gradient 12 / 深空 6）、真实 `colorCapability`（`min: 2`，精确 `max`）、`resizePalette`、`generateHarmoniousPalette`、离线 SVG 纹理生成器 |
| `src/data/paramSchemas.ts` | 全部 23 种 Paper 着色器 + LUMEN + ShaderGradient + 深空（极光/星云奇点两套）参数 Schema |
| `src/shaders/webgl2Runner.ts` | 原生 WebGL2 全屏着色器编译管理与调色板打包工具 |
| `src/shaders/cosmosShaders.ts` | 深空极光 WebGL2 片段着色器（体积极光帷幕、3D 视差星海、猎户座星云、引力奇点黑洞） |
| `src/components/NativeWebGL2View.tsx` | `cosmos` 原生 WebGL2 实时渲染与确定性 `renderAt(phase)` 视图组件 |
| `src/utils/thumbnails.ts` | 离线缩略图 URL 构造、CSS 渐变兜底与收藏配方 `320×180` 轻量快照抓帧工具 |
| `src/utils/popoverPosition.ts` | 悬停大图预览弹窗四向防裁边与视口钳制纯函数定位算法 |
| `src/components/PresetPreviewPopover.tsx` | Portal 渲染的 `360px` 深色毛玻璃 16:9 悬停大图预览弹窗 |
| `scripts/generate-thumbnails.mjs` | 离线 512×288 真实 WebP 缩略图批量生成与质量校验脚本（输出 `public/thumbnails/*.webp`） |
| `src/utils/storage.ts` | `localStorage`（`paper-shaders-studio:v2`）全量预设自动记忆、独立隔离收藏配方、精确去重切换收藏、重命名/复制/删除/JSON 导入导出、恢复默认（不删收藏） |
| `src/utils/imagePalette.ts` | 100% 本地离线图片主色聚类引擎（96×96 离屏采样 + 确定性加权 K-Means++，支持 `dark-studio` 暗室适配 / `faithful` 忠实原图与 `variantIndex` 换搭配） |
| `src/components/ImagePalettePopover.tsx` | 底部「传图取色」`300px` 深色毛玻璃浮层（支持点击上传、全局拖放、剪贴板 `⌘V`/`Ctrl+V` 粘贴、氛围切换与换搭配） |
| `src/utils/exporter.ts` | 按速度计算完整单圈周期、真单向闭环采样（LUMEN 原生相位 / 360° 旋转 / 双相位 Smoothstep 叠化）、WebCodecs + `mp4-muxer` H.264 MP4 封装与本地 `/api/encode-mp4` 兜底 |
| `src/utils/render-source.tsx` | 独立离屏精确分辨率（1920×1080 / 3840×2160）渲染源工厂，彻底隔离 DOM/HUD |
| `src/components/WallpaperStage.tsx` | 三大引擎统一舞台、确定性 `renderAt(seconds, phase)` 与 LUMEN 双向状态读取 |
| `src/components/TopBar.tsx` | 左上引擎分段切换 + `★ 收藏 (N)` 入口 + 序号胶囊 |
| `src/components/ExportPopover.tsx` | 右上极简弹卡（macOS 本地自动显示 `应用到 Mac` + `下载文件` 两段切换，支持 1080p/4K 一键静/动态壁纸、在线暂停/停止与完整循环 MP4/PNG 导出；非 macOS 自动隐藏 Mac 页签） |
| `src/utils/macosWallpaper.ts` | 前端 macOS 壁纸桥接 API、显示目标选项构造与跨平台 UI 隐藏判定 |
| `macos/WallpaperHelper.swift` | 零第三方依赖原生 macOS AppKit + AVFoundation 伴侣（多屏/全 Spaces 桌面底层 `AVPlayerLooper`、息屏/锁屏/遮挡自动省电暂停、无 Dock 菜单栏控制、`--list-displays`/`--status`/`--set-static`/`--daemon`） |
| `scripts/build-mac-helper.mjs` | darwin-only 自动按 SHA-256 编译管理脚本（二进制落盘于 `~/Library/Application Support/PaperShadersStudio/bin/`，绝不污染项目与分享包） |
| `scripts/macos-wallpaper.mjs` | Node 侧原生伴侣调用器（含唯一时间戳文件名防 `NSWorkspace` 缓存跳过、旧文件清理与 `detached` 独立进程拉起） |
| `src/components/BottomDock.tsx` | 底部自动隐藏控制坞（预设快选触发、单色拾色器、`- [N] +` 色数步进器、随机配色、速度、参数、收藏、恢复默认、暂停、全屏） |
| `src/components/ParamInspector.tsx` | `320px` 深色毛玻璃真实开源参数调试面板 |
| `src/components/PresetDrawer.tsx` | `P`/`K` 呼出的 16:9 缩略图网格快选与收藏抽屉（含悬停大图预览联动、搜索过滤、收藏 JSON 备份、二次确认「全部恢复默认」） |
| `vite.config.ts` | `/studio-project.json` 项目标识、仅限本机 `127.0.0.1` 的 `/api/macos-wallpaper/*` 桥接（非 macOS 返回 `supported: false`）与可选 `/api/encode-mp4` FFmpeg 兜底 |
| `scripts/launch.mjs` | 跨平台启动器（复用同目录实例、自动分配端口、跨 OS 打开浏览器、干净回收子进程） |
| `scripts/pack-share.mjs` | 零依赖纯 Node 分享 Zip 打包器（白名单 + 敏感路径扫描 + Unix 权限写入） |

## 4. 不可破坏的不变量
- **纯画布精准 16:9 无 UI 导出**：视频与 PNG 必须通过离屏精确 `1920×1080` / `3840×2160` 渲染源产出，永不截屏 HUD。
- **真单向无感循环**：禁止退回往返倒放；Paper/ShaderGradient 连续流场使用双缓冲 A/B + 尾段 25% `smoothstep` 单向叠化，LUMEN 使用原生相位 `i / N`（不重复终帧）。
- **快捷键隔离**：聚焦输入框、滑块、下拉框或弹窗（`isolatesCanvasShortcuts`）时，全局 `Space`/`←`/`→`/`R`/`F`/`P`/`K` 必须静默，仅 `Esc` 逐层关闭浮层。
- **恢复默认绝不删收藏**：单壁纸「恢复默认」与「全部恢复默认」都严禁删除 `favorites` 中的任何配方；收藏模式调参严禁污染 `presetStates`。
- **保持 `127.0.0.1` Secure Context**：WebCodecs (`VideoEncoder`) 依赖安全上下文，本地服务必须绑定 `127.0.0.1` 或 `localhost`。
- **macOS 原生伴侣隔离**：仅 `darwin` 编译并启用 `macos/WallpaperHelper.swift`，编译产物与媒体缓存放在 `~/Library/Application Support/PaperShadersStudio/`；非 macOS 平台返回 `supported: false` 并自动隐藏 macOS UI，分享包只含源码绝不打二进制。
- **零个人路径与零外链**：禁止写入本机用户目录绝对路径，禁止引入需要联网的远程字体/图片/HDR。

## 5. 常用命令
```bash
npm install          # 或 npm ci（按锁文件安装）
npm start            # 跨平台一键启动并自动打开浏览器（复用已有同目录实例）
npm run dev          # 直接启动 Vite 开发服务（端口被占自动顺延）
npm test             # 跨平台运行全部单元测试（tests/*.test.ts）
npm run build        # TypeScript 类型检查 + Vite 生产构建
npm run generate:thumbnails  # 批量渲染并校验全部 132 套离线 512×288 缩略图到 public/thumbnails/
npm run build:mac-helper  # 仅 macOS：手动预编译原生壁纸伴侣到系统 Application Support 目录
npm run pack:share   # 生成干净跨平台分享包 release/paper-shaders-studio-v*.zip
```
