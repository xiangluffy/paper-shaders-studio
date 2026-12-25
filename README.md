# Paper Shaders Studio V2

极简本地 WebGL 动态壁纸播放器 + 精准 **16:9 无感单向循环标准 H.264 MP4 导出** 工具（纯前端、零后端、100% 离线运行，支持 macOS / Windows / Linux）。

## 快速启动（2 步即用）

前置要求：**Node.js 20.19+**（[官网下载](https://nodejs.org)）。

### macOS
1. 解压压缩包后，双击根目录的 **`start.command`**（首次自动安装依赖并打开浏览器）。
2. 若系统阻止打开，请先核实下载来源，再到“系统设置 → 隐私与安全性 → 仍要打开”按提示确认；也可在终端运行 `npm ci` 与 `npm start`。

### Windows
- 直接双击根目录的 **`start.bat`**（自动检查 Node 版本、安装依赖并打开浏览器），或在终端运行：
  ```bat
  npm ci && npm start
  ```

### Linux（或任意系统命令行）
```bash
npm ci
npm start
```
> 如需仅启动不自动拉起浏览器，可设置环境变量 `PAPER_NO_OPEN=1`。`npm run dev` 在 5173 端口被占时会自动顺延。

### 本地助手安装与撤销

- macOS：`npm run package:mac-helper` 生成 `release/FocusLab-Wallpaper-Helper-macOS.zip`，内含完整 `FocusLab 壁纸小助手.app`。首次使用：将小助手移到“应用程序”并尝试打开；若提示开发者无法验证，请到“系统设置 → 隐私与安全性 → 仍要打开”，按提示确认。本测试包未公证，请仅在确认下载来源后放行。菜单栏提供手动控制、撤销全部配对与退出。
- Windows：从本次成功 Actions run 下载 artifact，再解压内层 `FocusLab-Wallpaper-Helper-Windows-x64.zip`，双击 `FocusLabHelper.exe`。当前测试包为原生 Win32 C++20 单文件助手（约 0.29 MB），无需安装 .NET 或 SDK。首次使用：解压后双击运行；若弹出 SmartScreen 提示，点“更多信息 → 仍要运行”。本测试包未签名，请仅在确认下载来源后运行。`--register-wake` / `--unregister-wake` 只管理本助手的用户级 URI；`--revoke` 清除 DPAPI 配对令牌。
- 任何一端都只监听 `127.0.0.1:47321`。网页关闭不停止已经运行的原生动态桌面；请在卡片或托盘/菜单栏手动停止。
- 本地下载用被 Git 忽略的 `/downloads/` 资源与清单；未准备时按钮禁用，素材导出仍可用。`VITE_HELPER_MAC_URL` / `VITE_HELPER_WIN_URL` 可覆盖下载地址，见 `.env.example`。线上默认指向 Releases 稳定文件名，但当前尚未发布；只有明确发布后才设置 `VITE_HELPER_DOWNLOADS_PUBLISHED=true` 启用远端入口。下载使用实际 GET 并验证 ZIP；本地包还验证清单大小与 SHA-256，不依赖跨源 HEAD。

准备本地测试包后，必须重新构建静态站：

```bash
npm ci
npm run package:mac-helper
# FOCUSLAB_WINDOWS_HELPER_ZIP 指向从准确 Actions run 解出的真实 Windows ZIP
FOCUSLAB_WINDOWS_HELPER_ZIP="./FocusLab-Wallpaper-Helper-Windows-x64.zip" npm run prepare:helper-downloads
npm run build
npm run preview -- --host 127.0.0.1
```

访问终端显示的 `http://127.0.0.1:4173/`，展开“下载壁纸小助手”即可下载本地包。只准备某个平台时只启用该平台下载；Windows 无需构建 Mac 包。每台机器的 `127.0.0.1:47321` 都指向该机器自己的助手，不能把 Mac 的 localhost 当作 Windows 服务地址。

Windows PowerShell（源码 ZIP 解压后，免 SDK/Git）：
```powershell
npm ci
$env:FOCUSLAB_WINDOWS_HELPER_ZIP = 'C:\path\to\FocusLab-Wallpaper-Helper-Windows-x64.zip'
npm run prepare:helper-downloads
npm run build
npm run preview -- --host 127.0.0.1
```
将示例 ZIP 路径换成从本次成功 Actions 页面下载并解压外层 artifact 后得到的内层文件；不要把外层 artifact ZIP 传给脚本。

---

## V2 核心功能

### 1. macOS / Windows 一键设为静态 / 动态桌面壁纸（1080p & 4K）
- 右上角「设为 Mac / Windows 壁纸」卡片只连接独立助手 `127.0.0.1:47321`，静态 `npm run preview` 与开发服务器行为一致。首次点击“配对本机小助手”后，在助手原生确认窗口点击“允许”；网页令牌按 origin 保存在 `localStorage`，Mac 助手写入当前用户私有 `~/Library/Application Support/PaperShadersStudio/pairing.json`（目录 0700、文件 0600），Windows 使用 DPAPI。配对令牌不会写入 URL 或日志。
- **macOS**：`FocusLab 壁纸小助手.app` 使用 AppKit + AVFoundation，动态层覆盖全 Spaces 与多显示器，关闭网页后继续运行；仅响应用户手动的暂停、继续与停止，不做遮挡/息屏/低电量自动暂停。可运行 `npm run package:mac-helper` 生成本地 ad-hoc 签名的 Universal 2 App（未 Developer ID 签名或公证）。
- **Windows**：本次 Actions 产出包含运行时的本地测试包；助手注册用户级 `focuslab-helper://wake`，静态壁纸调用系统接口，动态桌面通过原生 Win32 / Media Foundation 窗口挂载 WorkerW / Progman。Windows Explorer、Win+D、4K DPI 与 RTX 硬解的实际兼容表现由 XZ-PC 的 Phase 3 验收确认。
- 两端共用同一份 [protocol/focuslab-helper-v1.json](./protocol/focuslab-helper-v1.json)；错误、拓扑 revision、幂等键、250 MB MP4 限制和异步 operation 状态均按协议处理。

### 2. 免选秒数 · 按速度自动决定完整一圈 · 一键输出标准 H.264 MP4
- 默认按速度导出完整一圈，也可在“下载文件”中选择“自定义 3–60 秒”；选择“自动完整一圈”即可恢复默认时长，仍使用单向闭环采样。
- 切换到 **`下载文件`**（非 macOS 下为默认界面），选择 `1080p (1920×1080)` 或 `4K (3840×2160)` 后直接点击 **`一键导出完整循环 MP4`**（也可一键抓取 **4K PNG**）。
- 完整单圈时长由当前「速度」自动决定：
  - **LUMEN (18 套)**：`clamp(原生周期 / 速度, 3s, 45s)`，原生闭合圆相位采样；
  - **深空极光 (6 套)**：`clamp(12 / 速度, 4s, 45s)`，纯原生 WebGL2 数学闭环相位采样（单向流动、首尾零接缝）；
  - **纯旋转材质（`Waves` / `DotGrid` / `FlutedGlass`）**：`clamp(12 / 速度, 4s, 45s)`，精确单向 `0° → 360°`；
  - **其余 Paper 流场 & ShaderGradient**：`clamp(12 / 速度, 4s, 45s)`，单向双相位 Smoothstep 无缝叠化（全程向前流动、绝不倒放）。
- **纯前端导出零额外依赖**：主力使用浏览器内置 WebCodecs `VideoEncoder` + `mp4-muxer` 直接封装标准 H.264 MP4（推荐使用新版 Chrome / Edge）。若所用浏览器暂不支持 WebCodecs H.264，可按需安装系统 `ffmpeg` 启用本地自动转码兜底：
  - macOS：`brew install ffmpeg`
  - Windows：`winget install Gyan.FFmpeg`
  - Linux：`sudo apt install ffmpeg`

### 3. 在第三方动态壁纸软件中使用导出的 16:9 MP4
- **macOS**：除内置「一键设为 Mac 动态壁纸」外，也可把导出的 MP4 拖入 **DeskCanvas** / Plash / Aerial 等工具无缝循环播放。
- **Windows**：打开 **Wallpaper Engine** →「壁纸编辑器」→ 导入本地 MP4 视频壁纸。
- **Linux**：使用 **Hidamari** 导入本地 MP4 视频即可。

### 4. 配色数量控制（`- [N] +`）、传图提取关键配色、自动记忆、开源参数与收藏分享
- **132 套真实离线 16:9 缩略图**：按 `P` / `K` 或点击底部预设名打开快选抽屉，直接浏览全部 132 套壁纸的真实渲染 16:9 缩略图网格（零 WebGL 上下文压力）；卡片仅保留柔和边框和轻微缩放反馈，收藏配方仍保存当前调色后的专属快照。
- **配色数量步进器**：底部控制坞 `- [N] +` 实时增减配色数（下限 `≥ 2`，上限严格对齐各着色器真实能力：Paper 最高 `10` 色、深空 `2–5` 色、LUMEN `2–4` 色、ShaderGradient `2–3` 色、双色材质锁定 `2` 色）；点击单个色点可直接拾色微调。
- **传图 / 拖放 / 粘贴提取关键配色（100% 本地离线）**：
  - 点击底部 **`传图取色`** 按钮打开浮层选图，或**直接把图片拖进窗口**，或复制/截屏后直接 **`⌘V` / `Ctrl+V` 粘贴**，本地离线自动提取图片关键色并按当前壁纸色数 `N` 立即应用（不上传网络）；
  - 支持 **`暗室适配`**（默认，自动提炼深色桌面壁纸底色与协调层次）与 **`忠实原图`** 两种氛围一键切换，并可点击 **`换个搭配`** 从同张参考图轮换主辅色组合。
- **全量自动记忆**：全部 **132 套预设**（Paper 96 / LUMEN 18 / Gradient 12 / 深空 6）的配色、色数、速度与参数改动实时保存于浏览器 `localStorage`，刷新/重启即恢复最后调试态。
- **真实参数面板**：点击底部 **`参数`** 展开 `320px` 毛玻璃面板，调节全部 23 种 Paper 着色器、LUMEN（与原生面板双向同步）、ShaderGradient 及深空极光（光幕层数/褶皱/闪烁/星空密度/星云浓度/核心缩放等）的实时参数。
- **独立「★ 收藏」与 JSON 配方分享**：点击底部 **`★ 收藏`** 保存独立配方（同画面重复点击会切换取消收藏，绝不重复堆积；修改配色或参数后再点即存为新配方）；在快选抽屉（按 `P`）的「★ 收藏」页可重命名、复制、删除，或一键**导出 JSON 配方发给朋友导入**。
- **一键恢复默认（不删收藏）**：底部 **`恢复默认`** 重置当前壁纸；快选抽屉右上角 **`全部恢复默认`**（二次确认）重置全部 132 套预设调试记录，所有收藏完整保留。

---

## 快捷键

| 按键 | 功能 |
| --- | --- |
| `P` / `K` | 打开 / 收起预设与收藏快选抽屉 |
| `←` / `→` | 切换上一套 / 下一套壁纸（收藏模式下在收藏间切换） |
| `R` | 按当前色数 `N` 随机生成协调深色氛围配色 |
| `⌘V` / `Ctrl+V` | 粘贴剪贴板图片并离线提取关键配色（非文本输入焦距时生效） |
| `Space` | 暂停 / 恢复动画渲染 |
| `F` | 切换浏览器全屏 |
| `Esc` | 依次关闭传图取色浮层 / 参数面板 / 快选抽屉 / 导出弹卡 / LUMEN 原生面板 |

---

## 接续开发与再次打包分享

1. **AI 编程助手接续开发**：直接用 **Cursor / Claude Code / Codex / Antigravity** 打开本项目，先阅读根目录的 [AGENTS.md](./AGENTS.md) 与 [DESIGN_PLAN_V2.md](./DESIGN_PLAN_V2.md)，即可掌握完整架构与核心不变量。
2. **增补预设或参数**：
   - 预设数据在 `src/data/presets.ts`，开源参数面板定义在 `src/data/paramSchemas.ts`；
   - 新增或修改预设后，运行 `npm run generate:thumbnails` 自动刷新 `public/thumbnails/` 下全部离线 16:9 WebP 缩略图；
   - 改动后运行 `npm test && npm run build` 校验。
3. **重新生成跨平台分享 Zip**：
   ```bash
   npm run pack:share
   ```
   将在 `release/paper-shaders-studio-v<version>.zip` 生成不含 `node_modules`、`dist`、日志与个人路径的干净分享包。
