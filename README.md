# Paper Shaders Studio V2

极简本地 WebGL 动态壁纸播放器 + 精准 **16:9 无感单向循环标准 H.264 MP4 导出** 工具（纯前端、零后端、100% 离线运行，支持 macOS / Windows / Linux）。

## 快速启动（2 步即用）

前置要求：**Node.js 20.19+**（[官网下载](https://nodejs.org)）。

### macOS
1. 解压压缩包后，双击根目录的 **`start.command`**（首次自动安装依赖并打开浏览器）。
2. 如 macOS Gatekeeper 提示「无法验证开发者」：右键 `start.command` →「打开」，或在当前目录终端执行一次：
   ```bash
   xattr -dr com.apple.quarantine . && ./start.command
   ```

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

- macOS：运行 `npm run package:mac-helper`，打开 `release/FocusLab 壁纸小助手.app`，然后在网页卡片完成配对。该构建是本地 ad-hoc 签名，首次打开可能需要 Finder「右键 → 打开」；退出由菜单栏完成。
- Windows：从 `FocusLabHelper-win-x64` Actions artifact 解压 `FocusLabHelper-win-x64.zip`，双击 `FocusLabHelper.exe`（目标机需 .NET 10 Desktop Runtime）。`--register-wake` / `--unregister-wake` 只管理本助手的用户级 URI；`--revoke` 清除 DPAPI 配对令牌；`--exit` 请求运行中的助手退出。
- 任何一端都只监听 `127.0.0.1:47321`。网页关闭不停止已经运行的原生动态桌面；请在卡片或托盘/菜单栏手动停止。

---

## V2 核心功能

### 1. macOS / Windows 一键设为静态 / 动态桌面壁纸（1080p & 4K）
- 右上角「设为 Mac / Windows 壁纸」卡片只连接独立助手 `127.0.0.1:47321`，静态 `npm run preview` 与开发服务器行为一致。首次点击“配对本机小助手”后，在助手确认窗口输入 6 位码；网页令牌按 origin 保存在 `localStorage`，助手端分别使用 macOS Keychain 或 Windows DPAPI。
- **macOS**：`FocusLab 壁纸小助手.app` 使用 AppKit + AVFoundation，动态层覆盖全 Spaces 与多显示器，关闭网页后继续运行；仅响应用户手动的暂停、继续与停止，不做遮挡/息屏/低电量自动暂停。可运行 `npm run package:mac-helper` 生成本地 ad-hoc 签名的 Universal 2 App（未 Developer ID 签名或公证）。
- **Windows**：从本次 Actions artifact 下载框架依赖包，目标机需已有 .NET 10 Desktop Runtime；助手注册用户级 `focuslab-helper://wake`，静态壁纸调用系统接口，动态桌面宿主封装 WorkerW 与 Win11 Progman 重建路径。Windows 桌面、Explorer 重启与 RTX 硬解仍由 XZ-PC 的 Phase 3 真机验收确认。
- 两端共用同一份 [protocol/focuslab-helper-v1.json](./protocol/focuslab-helper-v1.json)；错误、拓扑 revision、幂等键、250 MB MP4 限制和异步 operation 状态均按协议处理。

### 2. 免选秒数 · 按速度自动决定完整一圈 · 一键输出标准 H.264 MP4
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
- **132 套真实离线 16:9 缩略图 + 悬停大图预览**：按 `P` / `K` 或点击底部预设名打开快选抽屉，直接浏览全部 132 套壁纸的真实渲染 16:9 缩略图网格（零 WebGL 上下文压力）；鼠标悬停或键盘聚焦任意卡片自动弹出防裁边高清大图预览弹窗，收藏配方还会顺手保存当前调色后的专属快照。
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
