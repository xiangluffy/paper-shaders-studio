import {
  Check,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Pause,
  Play,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { EngineId } from '../data/presets';
import {
  RESOLUTION_SPECS,
  type ExportProgress,
  type ExportResolution,
  type LoopCycleInfo,
} from '../utils/exporter';
import {
  buildDisplayTargetOptions,
  shouldShowMacWallpaperTab,
  type MacWallpaperStatus,
} from '../utils/macosWallpaper';

export type ExportPopoverTab = 'mac' | 'download';

interface ExportPopoverProps {
  isOpen: boolean;
  visible: boolean;
  activeEngine: EngineId;
  resolution: ExportResolution;
  cycleInfo: LoopCycleInfo;
  isRecording: boolean;
  isCapturingPng: boolean;
  progress: ExportProgress | null;
  statusMessage: { type: 'success' | 'error'; text: string } | null;
  macosStatus: MacWallpaperStatus;
  activeTab: ExportPopoverTab;
  displayTarget: string;
  isApplyingMacStatic: boolean;
  isApplyingMacLive: boolean;
  macLiveStageText: string | null;
  isControllingMac: boolean;
  isPairingHelper?: boolean;
  onToggleOpen: () => void;
  onChangeTab: (tab: ExportPopoverTab) => void;
  onChangeDisplayTarget: (target: string) => void;
  onChangeResolution: (res: ExportResolution) => void;
  onStartRecord: () => void;
  onCancelRecord: () => void;
  onCapturePng: () => void;
  onApplyMacStatic: () => void;
  onApplyMacLive: () => void;
  onCancelMacLive: () => void;
  onMacControl: (action: 'pause' | 'resume' | 'stop') => void;
  onPairHelper?: () => void;
  onWakeHelper?: () => void;
  onOpenLumenNativeExport: () => void;
}

const RESOLUTIONS: ExportResolution[] = ['1080p', '4k'];

export function ExportPopover({
  isOpen,
  visible,
  activeEngine,
  resolution,
  cycleInfo,
  isRecording,
  isCapturingPng,
  progress,
  statusMessage,
  macosStatus,
  activeTab,
  displayTarget,
  isApplyingMacStatic,
  isApplyingMacLive,
  macLiveStageText,
  isControllingMac,
  isPairingHelper = false,
  onToggleOpen,
  onChangeTab,
  onChangeDisplayTarget,
  onChangeResolution,
  onStartRecord,
  onCancelRecord,
  onCapturePng,
  onApplyMacStatic,
  onApplyMacLive,
  onCancelMacLive,
  onMacControl,
  onPairHelper,
  onWakeHelper,
  onOpenLumenNativeExport,
}: ExportPopoverProps) {
  const macSupported = shouldShowMacWallpaperTab(macosStatus);
  const effectiveTab: ExportPopoverTab = macSupported ? activeTab : 'download';
  const live = macSupported ? macosStatus.live : null;
  const isLiveRunning = Boolean(live?.running);
  const isLivePaused = Boolean(live?.paused);
  const helperPlatformLabel = macosStatus.platform === 'win32' ? 'Windows' : 'Mac';

  const isBusy = isRecording || isCapturingPng || isApplyingMacStatic || isApplyingMacLive;
  const showTrigger = visible || isOpen || isBusy;
  const percent = progress ? Math.min(100, Math.round(progress.ratio * 100)) : 0;
  const activeResLabel = resolution === '4k' ? '4K' : '1080p';

  const strategyLabel =
    cycleInfo.strategy === 'lumen-native'
      ? '原生闭环相位'
      : cycleInfo.strategy === 'shader-native-loop'
        ? '原生数学闭环'
        : cycleInfo.strategy === 'rotation-cycle'
          ? '360° 单向周转'
          : '单向无感叠化';

  const displayOptions = buildDisplayTargetOptions(macosStatus.displays);
  const liveResLabel = (live?.resolution || '4k').toUpperCase();
  const liveStateLabel = live?.paused ? '已暂停' : '运行中';

  return (
    <div
      className={`fixed top-5 right-5 z-40 flex flex-col items-end transition-all duration-300 ${
        showTrigger
          ? 'translate-y-0 opacity-100'
          : '-translate-y-1.5 pointer-events-none opacity-0'
      }`}
    >
      {/* Top-right pill trigger button */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        data-testid="export-trigger"
        className={`studio-glass flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium transition-all duration-200 ${
          isRecording || isApplyingMacLive
            ? 'border-[#60A5FA]/50 bg-[#1E3A8A]/65 text-white shadow-[0_4px_20px_rgba(59,130,246,0.4)]'
            : isOpen
              ? 'border-[#60A5FA]/40 bg-[#1E3A5F]/65 text-white'
              : 'bg-[#172844]/70 text-slate-100 hover:bg-[#1E3558]/80'
        }`}
      >
        {isApplyingMacLive ? (
          <>
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#60A5FA]" />
            <span className="font-mono-num">
              {macLiveStageText === '正在启用 Mac 动态壁纸...'
                ? '正在上桌...'
                : `设动态壁纸 · ${percent}%`}
            </span>
          </>
        ) : isRecording ? (
          <>
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#60A5FA]" />
            <span className="font-mono-num">导出 MP4 · {percent}%</span>
          </>
        ) : isLiveRunning ? (
          <>
            <span
              className={`h-2 w-2 rounded-full ${
                isLivePaused
                  ? 'bg-amber-400'
                  : 'animate-pulse bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
              }`}
            />
            <span>{isLivePaused ? '动态壁纸已暂停' : '动态壁纸运行中'}</span>
          </>
        ) : macSupported ? (
          <>
            <Monitor className="h-3.5 w-3.5 text-slate-200" />
            <span>壁纸与导出</span>
          </>
        ) : (
          <>
            <Download className="h-3.5 w-3.5 text-slate-200" />
            <span>导出循环壁纸</span>
          </>
        )}
      </button>

      {/* Compact 316px frosted glass popover */}
      {isOpen && (
        <div
          role="dialog"
          aria-label={macSupported ? '壁纸与导出面板' : '导出 16:9 壁纸素材'}
          className="studio-glass-popover mt-2.5 w-[316px] rounded-2xl p-4 text-slate-100"
        >
          {/* Top segmented mode switcher on macOS, or classic header on non-macOS */}
          {macSupported ? (
            <div
              role="tablist"
              aria-label="壁纸操作模式"
              className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'mac'}
                disabled={isRecording || isApplyingMacLive}
                onClick={() => onChangeTab('mac')}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12.5px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
                  effectiveTab === 'mac'
                    ? 'bg-[#4F8FFF] text-white shadow-[0_2px_12px_rgba(59,130,246,0.35)]'
                    : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                <span>设为 {helperPlatformLabel} 壁纸</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'download'}
                disabled={isRecording || isApplyingMacLive}
                onClick={() => onChangeTab('download')}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12.5px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
                  effectiveTab === 'download'
                    ? 'bg-[#4F8FFF] text-white shadow-[0_2px_12px_rgba(59,130,246,0.35)]'
                    : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>下载文件</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold tracking-tight text-slate-100">
                导出 16:9 壁纸素材
              </h2>
              <span className="rounded-full border border-white/[0.12] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                DeskCanvas 兼容
              </span>
            </div>
          )}

          {/* Shared Resolution selector (1080p / 4K) */}
          <div className="mt-3.5">
            <div className="mb-1.5 flex items-center justify-between text-[12px] text-slate-400">
              <span>分辨率</span>
              {macSupported && effectiveTab === 'download' && (
                <span className="rounded-full border border-white/[0.10] bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-slate-300">
                  DeskCanvas 兼容
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {RESOLUTIONS.map((resKey) => {
                const spec = RESOLUTION_SPECS[resKey];
                const selected = resolution === resKey;
                return (
                  <button
                    key={resKey}
                    type="button"
                    disabled={isBusy}
                    onClick={() => onChangeResolution(resKey)}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border py-2.5 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                      selected
                        ? 'border-[#7CB0FF]/60 bg-[#4F8FFF] text-white shadow-[0_4px_18px_rgba(59,130,246,0.36)]'
                        : 'border-white/10 bg-white/[0.035] text-slate-200 hover:bg-white/[0.07]'
                    }`}
                  >
                    <span className="text-[13px] font-semibold leading-tight">
                      {spec.label}
                    </span>
                    <span
                      className={`font-mono-num mt-0.5 text-[11px] ${
                        selected ? 'text-white/90' : 'text-slate-400'
                      }`}
                    >
                      {spec.dimensionsText}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {effectiveTab === 'mac' ? (
            <>
              {!macosStatus.paired ? (
                <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/[0.08] px-3 py-3">
                  <div className="flex items-center gap-2 text-[12px] font-medium text-amber-100">
                    <span className="h-2 w-2 rounded-full bg-amber-300" />
                    未配对本机小助手
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
                    点击配对后，在小助手确认窗口输入 6 位配对码。令牌仅保存于当前站点的本地存储。
                  </p>
                  <button
                    type="button"
                    disabled={isPairingHelper}
                    onClick={onPairHelper}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-full bg-[#4F8FFF] py-2 text-[12px] font-semibold text-white disabled:opacity-50"
                  >
                    {isPairingHelper ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    {isPairingHelper ? '等待配对确认…' : '配对本机小助手'}
                  </button>
                  <button
                    type="button"
                    onClick={onWakeHelper}
                    className="mt-1.5 w-full rounded-full border border-white/[0.12] bg-white/[0.04] py-1.5 text-[11px] text-slate-300 hover:bg-white/[0.08] hover:text-white"
                  >
                    我已安装 · 唤起小助手
                  </button>
                </div>
              ) : null}
              {/* Target display selector */}
              <div className="mt-3">
                <div className="mb-1.5 text-[12px] text-slate-400">目标显示器</div>
                <div className="flex flex-wrap gap-1.5">
                  {displayOptions.map((opt) => {
                    const selected =
                      displayOptions.length === 1 || displayTarget === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                    disabled={isBusy || !macosStatus.paired || displayOptions.length === 1}
                        onClick={() => onChangeDisplayTarget(opt.value)}
                        className={`max-w-full cursor-pointer truncate rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition disabled:cursor-default ${
                          selected
                            ? 'border-[#7CB0FF]/55 bg-[#4F8FFF]/20 text-blue-100'
                            : 'border-white/10 bg-white/[0.035] text-slate-300 hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Natural loop cycle info */}
              <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[11.5px] text-slate-300">
                <div className="font-mono-num flex items-center justify-between gap-2">
                  <span className="text-slate-200">
                    当前速度 {cycleInfo.effectiveSpeed.toFixed(1)}x · 完整一圈 {cycleInfo.cycleSec.toFixed(1)}s
                  </span>
                  <span className="text-[#7CB0FF]">16:9 MP4</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-400">
                  {strategyLabel} · {cycleInfo.fps}fps ({cycleInfo.totalFrames} 帧)
                  {cycleInfo.wasPausedFallback ? ' · 已暂停，按有效速度生成' : ''}
                </div>
              </div>

              {/* Primary action: One-click macOS Live Wallpaper */}
              <div className="mt-3.5">
                {isApplyingMacLive ? (
                  <div className="rounded-2xl border border-[#60A5FA]/35 bg-[#0F1E3A]/85 p-3">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="flex items-center gap-1.5 font-medium text-blue-200">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60A5FA]" />
                        {macLiveStageText ||
                          (progress?.phase === 'preparing'
                            ? '正在预热 GPU'
                            : progress?.phase === 'encoding'
                              ? '封装 H.264 MP4'
                              : `渲染 ${activeResLabel} 循环`)}
                      </span>
                      <span className="font-mono-num text-slate-200">
                        {percent}% · {progress?.renderedFrames ?? 0}/
                        {progress?.totalFrames ?? cycleInfo.totalFrames}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#4F8FFF] transition-all duration-100"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onCancelMacLive}
                      className="mt-2.5 flex w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] py-1.5 text-[12px] font-medium text-slate-200 transition hover:bg-white/[0.12] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                      取消操作
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onApplyMacLive}
                    disabled={isBusy || !macosStatus.paired}
                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#4F8FFF] py-2.5 text-[13px] font-semibold text-[#F8FAFC] shadow-[0_6px_22px_rgba(59,130,246,0.38)] transition-all duration-150 hover:bg-[#3B82F6] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>一键设为 {helperPlatformLabel} 动态壁纸</span>
                  </button>
                )}
              </div>

              {/* Secondary action: One-click macOS Static Wallpaper */}
              <button
                type="button"
                disabled={isBusy || !macosStatus.paired}
                onClick={onApplyMacStatic}
                className="mt-2.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] py-2.5 text-[13px] font-medium text-slate-100 transition-all duration-150 hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isApplyingMacStatic ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>正在设为静态壁纸 ({activeResLabel})...</span>
                  </>
                ) : (
                  <>
                    <ImageIcon className="h-3.5 w-3.5 text-slate-300" />
                    <span>一键设为 {helperPlatformLabel} 静态壁纸 ({activeResLabel})</span>
                  </>
                )}
              </button>

              {/* Running live wallpaper control bar */}
              {isLiveRunning && live && (
                <div className="mt-3 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.07] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isLivePaused ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                      />
                      <span className="truncate font-medium text-slate-100">
                        {liveStateLabel} · {liveResLabel}
                        {live.presetTitle ? ` · ${live.presetTitle}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isControllingMac || isApplyingMacLive}
                      onClick={() => onMacControl(live.paused ? 'resume' : 'pause')}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.06] py-1.5 text-[11.5px] font-medium text-slate-100 transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {live.paused ? (
                        <>
                          <Play className="h-3 w-3" />
                          <span>继续</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3" />
                          <span>暂停</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isControllingMac || isApplyingMacLive}
                      onClick={() => onMacControl('stop')}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/[0.10] py-1.5 text-[11.5px] font-medium text-rose-200 transition hover:bg-rose-500/[0.20] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Square className="h-3 w-3" />
                      <span>停止</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Auto-computed natural loop info (no manual duration picker) */}
              <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[11.5px] text-slate-300">
                <div className="font-mono-num flex items-center justify-between gap-2">
                  <span className="text-slate-200">
                    当前速度 {cycleInfo.effectiveSpeed.toFixed(1)}x · 完整一圈 {cycleInfo.cycleSec.toFixed(1)}s
                  </span>
                  <span className="text-[#7CB0FF]">16:9 MP4</span>
                </div>
                <div className="mt-0.5 text-[10.5px] text-slate-400">
                  {strategyLabel} · {cycleInfo.fps}fps ({cycleInfo.totalFrames} 帧)
                  {cycleInfo.wasPausedFallback ? ' · 已暂停，按有效速度导出' : ''}
                </div>
              </div>

              {/* Primary action: One-click full loop H.264 MP4 */}
              <div className="mt-3.5">
                {isRecording ? (
                  <div className="rounded-2xl border border-[#60A5FA]/35 bg-[#0F1E3A]/85 p-3">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="flex items-center gap-1.5 font-medium text-blue-200">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#60A5FA]" />
                        {progress?.phase === 'preparing'
                          ? '正在预热 GPU'
                          : progress?.phase === 'encoding'
                            ? '封装 H.264 MP4'
                            : `逐帧渲染 ${activeResLabel}`}
                      </span>
                      <span className="font-mono-num text-slate-200">
                        {percent}% · {progress?.renderedFrames ?? 0}/
                        {progress?.totalFrames ?? cycleInfo.totalFrames}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#4F8FFF] transition-all duration-100"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={onCancelRecord}
                      className="mt-2.5 flex w-full cursor-pointer items-center justify-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] py-1.5 text-[12px] font-medium text-slate-200 transition hover:bg-white/[0.12] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                      取消导出
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onStartRecord}
                    disabled={isBusy}
                    className="w-full cursor-pointer rounded-full bg-[#4F8FFF] py-2.5 text-[13px] font-semibold text-[#F8FAFC] shadow-[0_6px_22px_rgba(59,130,246,0.38)] transition-all duration-150 hover:bg-[#3B82F6] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    一键导出完整循环 MP4
                  </button>
                )}
              </div>

              {/* Secondary action: Capture PNG */}
              <button
                type="button"
                disabled={isBusy}
                onClick={onCapturePng}
                className="mt-2.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.04] py-2.5 text-[13px] font-medium text-slate-100 transition-all duration-150 hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCapturingPng ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>正在生成 PNG...</span>
                  </>
                ) : (
                  <span>抓取当前帧 PNG (4K)</span>
                )}
              </button>

              {/* LUMEN native seamless loop exporter fallback */}
              {activeEngine === 'lumen' && !isRecording && (
                <button
                  type="button"
                  onClick={onOpenLumenNativeExport}
                  className="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-transparent py-1.5 text-[11.5px] text-slate-300 transition hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-white"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>呼出 LUMEN 原生调参 / 导出器</span>
                </button>
              )}
            </>
          )}

          {/* Status feedback banner */}
          {statusMessage && (
            <div
              className={`mt-2.5 flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11.5px] ${
                statusMessage.type === 'success'
                  ? 'border border-emerald-400/25 bg-emerald-500/[0.12] text-emerald-200'
                  : 'border border-rose-400/25 bg-rose-500/[0.12] text-rose-200'
              }`}
            >
              {statusMessage.type === 'success' && (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
              )}
              <span role="status" className="break-words">
                {statusMessage.text}
              </span>
            </div>
          )}

          {/* Bottom hint */}
          <p className="mt-3 text-center text-[11px] text-slate-400/85">
            {effectiveTab === 'mac'
              ? '原生硬解铺在桌面图标后，仅响应手动暂停、继续与停止'
              : '纯画布精准 16:9 · 无感单向循环标准 H.264 MP4'}
          </p>
        </div>
      )}
    </div>
  );
}
