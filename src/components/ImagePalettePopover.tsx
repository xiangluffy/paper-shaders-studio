import { useRef } from 'react';
import { ImagePlus, RefreshCw, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import type { ImagePaletteMode } from '../utils/imagePalette';

interface ImagePalettePopoverProps {
  isOpen: boolean;
  previewUrl: string | null;
  fileName: string | null;
  mode: ImagePaletteMode;
  candidates: string[];
  activeColors: string[];
  colorCount: number;
  maxColors: number;
  isExtracting: boolean;
  errorText: string | null;
  disabled: boolean;
  isRainEngine?: boolean;
  useAsRainBackground?: boolean;
  onToggleRainBackground?: (enabled: boolean) => void;
  onSelectFile: (file: File) => void;
  onChangeMode: (mode: ImagePaletteMode) => void;
  onNextVariant: () => void;
  onReapplyCurrentCount: () => void;
  onClearImage: () => void;
  onClose: () => void;
}

export function ImagePalettePopover({
  isOpen,
  previewUrl,
  fileName,
  mode,
  candidates,
  activeColors,
  colorCount,
  maxColors,
  isExtracting,
  errorText,
  disabled,
  isRainEngine = false,
  useAsRainBackground = false,
  onToggleRainBackground,
  onSelectFile,
  onChangeMode,
  onNextVariant,
  onReapplyCurrentCount,
  onClearImage,
  onClose,
}: ImagePalettePopoverProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const activeSet = new Set(activeColors.map((c) => c.toLowerCase()));

  return (
    <aside
      role="dialog"
      aria-label="传图提取关键配色"
      className="studio-glass-drawer fixed bottom-[104px] left-1/2 z-40 w-[min(300px,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl p-3.5 text-slate-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ImagePlus className="h-3.5 w-3.5 text-[#60A5FA]" />
          <h3 className="text-[13px] font-semibold tracking-tight text-slate-100">
            传图提取关键配色
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭取色浮层"
          title="关闭 (Esc)"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        aria-label="选择参考图片"
        disabled={disabled || isExtracting}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onSelectFile(f);
        }}
      />

      {/* Upload / Preview dropzone */}
      <div className="mt-2.5">
        {previewUrl ? (
          <div className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#0B1220]">
            <img
              src={previewUrl}
              alt={fileName || '参考图缩略图'}
              className="h-24 w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1.5 bg-gradient-to-t from-[#090E18]/90 via-[#090E18]/60 to-transparent px-2.5 pt-4 pb-1.5">
              <span className="truncate text-[10.5px] text-slate-200">
                {fileName || '参考图片'}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={disabled || isExtracting}
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer rounded-full border border-white/15 bg-[#090E18]/75 px-2 py-0.5 text-[10.5px] font-medium text-slate-100 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  更换图片
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onClearImage}
                  aria-label="清除参考图片"
                  title="清除参考图片"
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#090E18]/75 text-slate-300 transition hover:bg-rose-500/30 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled || isExtracting}
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/20 bg-white/[0.03] px-3 py-5 text-center transition hover:border-[#60A5FA]/60 hover:bg-[#3B82F6]/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlus className="h-5 w-5 text-[#60A5FA]" />
            <span className="text-[12px] font-medium text-slate-200">
              {isExtracting ? '正在本地分析色彩…' : '点击选图 · 拖入窗口 · ⌘V 粘贴'}
            </span>
            <span className="text-[10.5px] text-slate-400">
              100% 本地离线提取，图片不上传网络
            </span>
          </button>
        )}
      </div>

      {/* Optional custom rain window backdrop toggle when viewing rain engine */}
      {isRainEngine && previewUrl && onToggleRainBackground && (
        <label className="mt-2.5 flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 text-[11.5px] text-slate-200 transition hover:bg-white/[0.06]">
          <span className="leading-snug">同时作为雨窗窗外背景</span>
          <input
            type="checkbox"
            checked={useAsRainBackground}
            disabled={disabled || isExtracting}
            onChange={(e) => onToggleRainBackground(e.target.checked)}
            className="h-3.5 w-3.5 cursor-pointer accent-[#4F8FFF]"
          />
        </label>
      )}

      {/* Mode segmented toggle: 暗室适配 / 忠实原图 */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-slate-400">取色氛围</span>
        <div
          role="radiogroup"
          aria-label="取色氛围模式"
          className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] p-0.5"
        >
          {(
            [
              { id: 'dark-studio', label: '暗室适配' },
              { id: 'faithful', label: '忠实原图' },
            ] as const
          ).map((opt) => {
            const selected = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                onClick={() => onChangeMode(opt.id)}
                className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition ${
                  selected
                    ? 'bg-[#4F8FFF] text-white shadow-[0_2px_10px_rgba(59,130,246,0.35)]'
                    : 'text-slate-300 hover:text-white'
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Candidate key colors preview */}
      {candidates.length > 0 && (
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">提取关键色 ({candidates.length})</span>
            <span className="font-mono-num text-slate-300">
              已用 {colorCount} / 上限 {maxColors}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="提取出的候选关键色">
            {candidates.map((hex, i) => {
              const inUse = activeSet.has(hex.toLowerCase());
              return (
                <span
                  key={`${hex}-${i}`}
                  title={inUse ? `${hex}（已应用）` : hex}
                  className={`h-4 w-4 rounded-full transition-transform ${
                    inUse
                      ? 'scale-105 ring-2 ring-[#60A5FA] ring-offset-1 ring-offset-[#090E18]'
                      : 'opacity-65 ring-1 ring-white/25'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Inline mild error banner */}
      {errorText && (
        <div
          role="alert"
          className="mt-2.5 rounded-xl border border-rose-400/25 bg-rose-500/[0.12] px-2.5 py-1.5 text-[11.5px] text-rose-200"
        >
          {errorText}
        </div>
      )}

      {/* Actions: Swap combination + reapply */}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={disabled || !previewUrl || isExtracting}
          onClick={onNextVariant}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#4F8FFF] py-1.5 text-[12px] font-medium text-white shadow-[0_4px_14px_rgba(59,130,246,0.32)] transition hover:bg-[#3B82F6] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-500 disabled:shadow-none"
        >
          <Shuffle className="h-3.5 w-3.5" />
          <span>换个搭配</span>
        </button>

        {previewUrl && (
          <button
            type="button"
            disabled={disabled || isExtracting}
            onClick={onReapplyCurrentCount}
            title={`按当前 ${colorCount} 色重新应用此图配色`}
            className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-[11.5px] font-medium text-slate-200 transition hover:bg-white/[0.12] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className="h-3 w-3" />
            <span>重提</span>
          </button>
        )}
      </div>

      {/* Bottom tip */}
      <p className="mt-2.5 flex items-center justify-center gap-1 text-[10.5px] text-slate-400/85">
        <Sparkles className="h-3 w-3 text-[#60A5FA]/80" />
        <span>满意后可直接点 ★ 收藏</span>
      </p>
    </aside>
  );
}
