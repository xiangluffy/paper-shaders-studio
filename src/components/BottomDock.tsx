import {
  ArrowLeft,
  ArrowRight,
  ChevronUp,
  ImagePlus,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type { WallpaperPreset } from '../data/presets';

interface BottomDockProps {
  preset: WallpaperPreset;
  displayTitle: string;
  isFavoriteMode: boolean;
  isFavorited: boolean;
  colors: string[];
  colorCount: number;
  speed: number;
  isPlaying: boolean;
  isFullscreen: boolean;
  isDrawerOpen: boolean;
  isParamOpen: boolean;
  isImagePaletteOpen: boolean;
  hasReferenceImage: boolean;
  isModified: boolean;
  isRecording: boolean;
  toastText: string | null;
  visible: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggleDrawer: () => void;
  onToggleParams: () => void;
  onToggleImagePalette: () => void;
  onSaveFavorite: () => void;
  onChangeColorCount: (nextCount: number) => void;
  onChangeSingleColor: (index: number, hex: string) => void;
  onRandomizeColors: () => void;
  onChangeSpeed: (speed: number) => void;
  onTogglePlay: () => void;
  onToggleFullscreen: () => void;
  onResetDefaults: () => void;
}

export function BottomDock({
  preset,
  displayTitle,
  isFavoriteMode,
  isFavorited,
  colors,
  colorCount,
  speed,
  isPlaying,
  isFullscreen,
  isDrawerOpen,
  isParamOpen,
  isImagePaletteOpen,
  hasReferenceImage,
  isModified,
  isRecording,
  toastText,
  visible,
  onPrev,
  onNext,
  onToggleDrawer,
  onToggleParams,
  onToggleImagePalette,
  onSaveFavorite,
  onChangeColorCount,
  onChangeSingleColor,
  onRandomizeColors,
  onChangeSpeed,
  onTogglePlay,
  onToggleFullscreen,
  onResetDefaults,
}: BottomDockProps) {
  const isStatic = preset.engine === 'static';
  const cap = preset.colorCapability;
  const isFixedCount = Boolean(cap.fixed) || cap.min === cap.max;
  const canDec = !isFixedCount && colorCount > cap.min && !isRecording;
  const canInc = !isFixedCount && colorCount < cap.max && !isRecording;
  const compactDots = colors.length > 4;
  const overlappingDots = colors.length > 5;

  return (
    <div
      className={`fixed bottom-7 left-1/2 z-40 flex -translate-x-1/2 flex-col items-center gap-2 transition-all duration-300 ${
        visible
          ? 'translate-y-0 opacity-100'
          : 'translate-y-2 pointer-events-none opacity-0'
      }`}
    >
      {/* Subtle transient feedback toast (avoid overlapping drawer or image popover) */}
      {toastText && !isDrawerOpen && !isImagePaletteOpen && (
        <div
          role="status"
          className="studio-glass rounded-full px-3.5 py-1 text-[12px] font-medium text-blue-100"
        >
          {toastText}
        </div>
      )}

      {/* Main frosted pill control dock */}
      <div data-testid="bottom-dock" data-dock-mode={isStatic ? 'static' : 'dynamic'} className="studio-glass flex max-w-[96vw] items-center gap-2 overflow-x-auto rounded-full px-3 py-2 sm:gap-2.5 sm:px-3.5">
        {isStatic ? (
          <>
            {/* Static wallpaper streamlined dock: ← / centered preset capsule / → | 静态 4K · ★ 收藏 · 全屏 */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onPrev}
                disabled={isRecording}
                data-testid="dock-prev"
                title={isFavoriteMode ? '上一条收藏 (←)' : '上一套壁纸 (←)'}
                aria-label="上一套预设"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onToggleDrawer}
                aria-expanded={isDrawerOpen}
                data-testid="dock-preset"
                title={`${displayTitle} · 展开预设与收藏快选抽屉 (P)`}
                className={`group flex h-7 w-[204px] min-w-[204px] max-w-[204px] shrink-0 cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-full px-2.5 py-1 text-[13px] font-medium tracking-tight transition-all duration-150 ${
                  isDrawerOpen
                    ? 'bg-[#3B82F6]/25 text-white ring-1 ring-[#3B82F6]/45'
                    : 'text-slate-100 hover:bg-white/[0.07]'
                }`}
              >
                {isFavoriteMode && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-300" />}
                <span className="truncate">{displayTitle}</span>
                <ChevronUp
                  className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-slate-200 ${
                    isDrawerOpen ? 'rotate-180 text-[#60A5FA]' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={onNext}
                disabled={isRecording}
                data-testid="dock-next"
                title={isFavoriteMode ? '下一条收藏 (→)' : '下一套壁纸 (→)'}
                aria-label="下一套预设"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                data-testid="dock-static-badge"
                className="font-mono-num shrink-0 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-300 select-none"
              >
                静态 4K
              </span>

              <button
                type="button"
                disabled={isRecording}
                onClick={onSaveFavorite}
                aria-pressed={isFavorited}
                aria-label={isFavorited ? '取消收藏' : '加入收藏'}
                title={isFavorited ? '已收藏，点击取消收藏' : '将此静态壁纸加入收藏'}
                className={`flex w-[76px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65 disabled:cursor-not-allowed disabled:opacity-40 ${
                  isFavorited
                    ? 'bg-amber-500/25 text-amber-100 hover:bg-amber-500/35'
                    : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isFavorited ? 'fill-amber-400 text-amber-300' : 'text-amber-300/90'
                  }`}
                />
                <span>{isFavorited ? '已收藏' : '收藏'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? '退出全屏 (F)' : '进入全屏 (F)'}
                aria-label={isFullscreen ? '退出全屏' : '进入全屏'}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-200 transition hover:bg-white/[0.09] hover:text-white"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </>
        ) : (
          <>
        {/* Fixed navigation order: previous, next, preset title. */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onPrev}
            disabled={isRecording}
            data-testid="dock-prev"
            title={isFavoriteMode ? '上一条收藏 (←)' : '上一套预设 (←)'}
            aria-label="上一套预设"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={isRecording}
            data-testid="dock-next"
            title={isFavoriteMode ? '下一条收藏 (→)' : '下一套预设 (→)'}
            aria-label="下一套预设"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleDrawer}
            aria-expanded={isDrawerOpen}
            data-testid="dock-preset"
            title={`${displayTitle} · 展开预设与收藏快选抽屉 (P)`}
            className={`group flex h-7 w-[204px] min-w-[204px] max-w-[204px] shrink-0 cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-full px-2.5 py-1 text-[13px] font-medium tracking-tight transition-all duration-150 ${
              isDrawerOpen
                ? 'bg-[#3B82F6]/25 text-white ring-1 ring-[#3B82F6]/45'
                : 'text-slate-100 hover:bg-white/[0.07]'
            }`}
          >
            {isFavoriteMode && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-300" />}
            <span className="truncate">{displayTitle}</span>
            <ChevronUp
              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-slate-200 ${
                isDrawerOpen ? 'rotate-180 text-[#60A5FA]' : ''
              }`}
            />
          </button>
        </div>

        <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

        {/* Interactive color swatches + count stepper (- [N] +) + randomize */}
        <div className="flex shrink-0 items-center gap-2">
          <div data-testid="dock-colors" className="flex h-7 w-[100px] min-w-[100px] max-w-[100px] shrink-0 items-center justify-center">
            <div data-testid="palette-capsule" className="flex h-7 w-fit max-w-full items-center rounded-full bg-white/[0.06]">
              <div
                data-testid="palette-scroll"
                className="flex h-full w-fit max-w-full items-center overflow-x-auto overflow-y-hidden scroll-smooth rounded-full px-[5px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                aria-label="当前主题色板"
              >
                <div className={`flex w-max shrink-0 items-center ${overlappingDots ? '-space-x-1.5' : compactDots ? 'gap-0.5' : 'gap-1'}`}>
                  {colors.map((hex, i) => (
                    <label
                      key={`swatch-${i}`}
                      data-testid="palette-swatch"
                      data-color-index={i}
                      title={`点击微调色槽 ${i + 1} (${hex})`}
                      className={`relative block aspect-square shrink-0 cursor-pointer rounded-full shadow-[0_1px_4px_rgba(0,0,0,0.45),inset_0_0_0_1px_rgba(255,255,255,0.22)] transition-transform duration-150 hover:z-10 hover:scale-125 focus-within:z-20 focus-within:ring-2 focus-within:ring-[#60A5FA]/80 ${
                        compactDots ? 'h-3.5 w-3.5' : 'h-4 w-4'
                      }`}
                      style={{ backgroundColor: hex }}
                    >
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#3b82f6'}
                        disabled={isRecording}
                        aria-label={`微调第 ${i + 1} 个颜色`}
                        onChange={(e) => onChangeSingleColor(i, e.target.value)}
                        className="sr-only"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Color count stepper: - [N] + */}
          <div
            aria-label="配色数量"
            className={`flex w-[66px] shrink-0 items-center rounded-full px-0.5 py-0.5 ${
              isFixedCount
                ? 'bg-white/[0.03] text-slate-500'
                : 'bg-white/[0.06] text-slate-200'
            }`}
            title={
              isFixedCount
                ? `该着色器固定为 ${cap.max} 色（前景 + 背景）`
                : `调整配色数量 (${cap.min}–${cap.max} 色)`
            }
          >
            <button
              type="button"
              disabled={!canDec}
              onClick={() => onChangeColorCount(colorCount - 1)}
              aria-label="减少配色数量"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span
              aria-label="当前配色数量"
              className="font-mono-num min-w-[20px] text-center text-[11.5px] font-medium select-none"
            >
              {colorCount}
            </span>
            <button
              type="button"
              disabled={!canInc}
              onClick={() => onChangeColorCount(colorCount + 1)}
              aria-label="增加配色数量"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            disabled={isRecording}
            onClick={onRandomizeColors}
            title={`按当前 ${colorCount} 色随机配色 (R)`}
            className="flex w-[88px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-white/[0.06] px-2.5 py-1 text-[12px] font-medium text-slate-200 transition hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Shuffle className="h-3.5 w-3.5 shrink-0 text-slate-300" />
            <span>随机配色</span>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={onToggleImagePalette}
            aria-expanded={isImagePaletteOpen}
            aria-label="传图取色"
            title="上传、拖放或粘贴图片提取关键配色 (支持 ⌘V / Ctrl+V)"
            className={`relative flex w-[88px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
              isImagePaletteOpen
                ? 'bg-[#3B82F6]/30 text-white ring-1 ring-[#60A5FA]/50'
                : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            <ImagePlus className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
            <span>传图取色</span>
            {hasReferenceImage && !isImagePaletteOpen && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#60A5FA]" />
            )}
          </button>
        </div>

        <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

        {/* Speed slider */}
        <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px] text-slate-400">
          <span className="select-none">速度</span>
          <span data-testid="dock-speed-value" className="font-mono-num w-[34px] min-w-[34px] text-right tabular-nums text-slate-200">{speed.toFixed(1)}x</span>
          <input
            type="range"
            min={0.1}
            max={2.0}
            step={0.1}
            value={speed}
            disabled={isRecording}
            aria-label="动画速度"
            onChange={(e) => onChangeSpeed(parseFloat(e.target.value))}
            className="studio-slider w-16 disabled:cursor-not-allowed disabled:opacity-50"
          />
        </label>

        <div className="h-4 w-px shrink-0 bg-white/[0.08]" />

        {/* Params, Favorite, Restore default, Play/Pause, Fullscreen */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={isRecording}
            onClick={onToggleParams}
            aria-expanded={isParamOpen}
            title="调试当前引擎的真实开源参数"
            className={`flex w-[64px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65 ${
              isParamOpen
                ? 'bg-[#3B82F6]/30 text-white ring-1 ring-[#60A5FA]/50'
                : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>参数</span>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={onSaveFavorite}
            aria-pressed={isFavorited}
            aria-label={isFavorited ? '取消收藏' : '加入收藏'}
            title={isFavorited ? '已收藏，点击取消收藏' : '将当前配色与参数保存为独立收藏'}
            className={`flex w-[76px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65 disabled:cursor-not-allowed disabled:opacity-40 ${
              isFavorited
                ? 'bg-amber-500/25 text-amber-100 hover:bg-amber-500/35'
                : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 shrink-0 ${
                isFavorited ? 'fill-amber-400 text-amber-300' : 'text-amber-300/90'
              }`}
            />
            <span>{isFavorited ? '已收藏' : '收藏'}</span>
          </button>

          <button
            type="button"
            onClick={onResetDefaults}
            disabled={!isModified || isRecording}
            aria-label="恢复默认设置"
            title={
              isModified
                ? '恢复当前壁纸出厂默认配色、色数、速度与参数（不删除收藏）'
                : '当前已是出厂默认设置'
            }
            className={`flex w-[88px] shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65 ${
              isModified
                ? 'bg-[#1d4ed8]/40 text-blue-100 hover:bg-[#1d4ed8]/55'
                : 'bg-white/[0.03] text-slate-500'
            } disabled:cursor-not-allowed disabled:opacity-55`}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>恢复默认</span>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={onTogglePlay}
            title={isPlaying ? '暂停渲染 (Space)' : '继续播放 (Space)'}
            aria-label={isPlaying ? '暂停' : '播放'}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-200 transition hover:bg-white/[0.09] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? '退出全屏 (F)' : '进入全屏 (F)'}
            aria-label={isFullscreen ? '退出全屏' : '进入全屏'}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-200 transition hover:bg-white/[0.09] hover:text-white"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
          </>
        )}
      </div>

    </div>
  );
}
