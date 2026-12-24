# Paper Shaders Studio V2 — 完整无感循环 MP4、配色数量控制与收藏独立调参方案

> 基于 V2 迭代规划，保留原有极简深色氛围蓝毛玻璃视觉语言（参考 `design-preview.png`），全面升级导出闭环、配色控制、开源参数调试与持久化收藏体验。

---

## 一、核心升级总览

### 1. 免选秒数 · 按速度自然决定完整一圈 · 一键输出标准 H.264 MP4
- **导出卡极简化**：彻底移除 `8s / 12s / 15s` 与自定义秒数输入；仅保留：
  1. 分辨率切换：`1080p (1920×1080)` / `4K (3840×2160)`（严格 16:9，DeskCanvas 兼容）
  2. 主行动按钮：**`一键导出完整循环 MP4`**（自动展示按当前速度计算出的完整一圈时长，如 `当前速度 0.8x · 完整一圈 15.0s · 16:9 MP4`）
  3. 次行动按钮：**`抓取当前帧 PNG (4K)`**
- **单圈完整时长 strictly 与「速度」挂钩**：
  - **LUMEN（18 套）**：使用各预设开源原生周期 `loop`（约 `7–9s`），`cycleSec = clamp(loop / effectiveSpeed, 3, 45)`；
  - **Paper（96 套）& ShaderGradient（12 套）**：基准 `1.0x` 完整单圈时长 `12s`，`cycleSec = clamp(12 / effectiveSpeed, 4, 45)`（速度越快单圈越短、速度越慢单圈越长；暂停态给出友好提示或按默认速度计算）。
- **真·单向无感循环（告别机械往返倒放）**：
  - **LUMEN（18 套）**：原生闭合圆相位采样 `phase = i / N`（`i = 0 .. N-1`，停在最后一帧 `1 - 1/N`，无首尾重复帧微顿）；
  - **纯旋转周期材质（`Waves`、`DotGrid`、`FlutedGlass`）**：精确单向旋转 `0° → 360° × (N-1)/N`，数学级绝对无缝；
  - **其余 Paper 流场 & ShaderGradient（100+ 套）**：**单向双相位 S 曲线无缝叠化（Dual-Phase Smoothstep Crossfade Loop）**——全程单向向前推进不倒放，在尾段最后 `25%` 帧区间内，用 `smoothstep` 将 `t0 + p * travel` 与 `t0 + (p - 1) * travel` 平滑叠化，第 `N-1` 帧精确过渡到即将衔接第 `0` 帧（`t0`）的位置，全程流畅无折返、无跳变。
- **100% 稳定输出标准 H.264 `.mp4`（绝不掉帧、绝不回退 WebM）**：
  - 优先采用**逐帧确定性离线渲染 + WebCodecs `VideoEncoder` (H.264) + `mp4-muxer` (`faststart`)** 封装标准 `.mp4`；
  - 若浏览器不支持对应硬件/软件 H.264 编码，自动降级至 Vite 本地开发服务中间件 `/api/export-mp4`（调用项目/本机已有 `ffmpeg` 封装 `H.264 yuv420p +faststart`），保证每个下载文件均可通过容器、尺寸、时长与首末帧连贯性验证，直接导入 DeskCanvas。

---

### 2. 随机配色数量控制（下限 ≥ 2，默认即出厂数量，上限尊重开源着色器真实能力）
- 在底部控制坞色板与「随机配色」按钮旁，增加紧凑数量步进器 `- [N] +`：
  - **下限永远为 `2`**（不可少于 2）；
  - **默认值** = 当前套壁纸出厂初始颜色数量（原生仅 1 色的极少数预设自动钳制为 `2`）；
  - **上限** 严格读取当前开源引擎的真实最大色槽数（不造假色块）：
    - `MeshGradient`、`SimplexNoise`、`SmokeRing`、`DotOrbit`、`Heatmap`、`Swirl`、`Warp`：`2–10` 色
    - `Metaballs`：`2–8` 色
    - `ColorPanels`、`GrainGradient`：`2–7` 色
    - `GemSmoke`：`2–6` 色
    - `GodRays`、`PulsingBorder`、`Voronoi`：`2–5` 色
    - `LUMEN (18 套)`：`2–4` 色
    - `NeuroNoise`、`DotGrid`、`FlutedGlass`、`ShaderGradient (12 套)`：`2–3` 色
    - `Spiral`、`Dithering`、`LiquidMetal`、`Waves`、`PerlinNoise`、`Water`：固定 `2` 色（前景色 + 背景色，步进器锁定显示 `2`）
- 支持点击单个色点进行原生拾色微调；按 `R` 或点「随机配色」严格按当前数量 `N` 生成协调深色氛围色板。

---

### 3. 全量壁纸自动记忆「最后一次调试」+「独立可调开源参数的收藏系统」+「一键恢复默认」

#### 3.1 全量自动持久化（`localStorage` 跨刷新/跨重启保留）
- 对任意一款 126 套壁纸所做的**配色、颜色数量、速度、开源专属参数**修改，自动静默保存到本地；
- 同时记住上次退出时停留在哪一款壁纸（或哪一条收藏）以及分辨率偏好；
- 下次打开或来回切换任意壁纸，**全部默认呈现各自最后一次调试好的状态**。

#### 3.2 「我的收藏」—— 独立完整配方，支持按开源项目真实参数独立微调
- 左上角引擎栏新增 **`★ 收藏 (N)`** 入口，底部控制坞新增 **`★ 收藏`** 与 **`参数`** 按钮：
  - 点击 **`★ 收藏`**，将当前壁纸的**完整状态**（所属预设 + 配色 + 颜色数量 + 速度 + 该引擎当前真实开源参数）存为一条独立的收藏配方（同一款壁纸可存多套不同配色/参数方案）；
  - 在「我的收藏」模式下切换任意收藏条目，**调整它的配色、色数、速度或开源参数，仅实时更新该条收藏本身，完全独立，不影响原预设或其他收藏**；
  - 支持在收藏列表中一键重命名、复制、删除，以及一键导出/导入本地 JSON 备份。
- **真实开源参数面板（点底部 `参数` 展开，宽 `320px` 深色毛玻璃浮层，平时隐藏保持极简）**：
  - **Paper Shaders（23 种组件）**：逐组件映射到 `@paper-design/shaders-react` 官方真实参数（如 `distortion`、`swirl`、`grainMixer`、`grainOverlay`、`shape`、`softness`、`intensity`、`noise`、`density`、`blur`、`count`、`size`、`angle`、`repetition`、`contour`、`bloom`、`twist`、`bandCount`、`waves`、`caustic`、`scale` 等）；
  - **LUMEN Shaders（18 套）**：映射原生真实参数（`scale`、`complex`、`warp`、`flow`、`light`、`gloss`、`irid`、`glow`、`grain`、`contrast`、`sat`、`travel`、`seed`），并与原生调参面板双向同步；
  - **ShaderGradient（12 套）**：映射 `@shadergradient/react` 官方参数（`type`、`uStrength`、`uDensity`、`uFrequency`、`uAmplitude`、`cDistance`、`cPolarAngle`、`cAzimuthAngle`、`brightness`、`reflection`、`grain`）。

#### 3.3 一键恢复默认（绝不误删收藏）
- **当前壁纸恢复默认（底部控制坞「恢复默认」按钮）**：一键把当前壁纸（或当前选中的收藏条目）退回该壁纸的**出厂默认配色、出厂默认颜色数量、默认速度与默认开源参数**；**绝不删除收藏记录**。
- **全部壁纸恢复默认（快选抽屉右上角，二次确认防误点）**：一键清空全部 126 款壁纸的「最后一次调试记录」，全部退回出厂初始态；**依然保留所有已收藏配方**。
