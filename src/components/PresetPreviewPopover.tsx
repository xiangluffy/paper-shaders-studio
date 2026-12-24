import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Star } from 'lucide-react';
import { ENGINE_META, type EngineId } from '../data/presets';
import {
  computePreviewPopoverPosition,
  type RectLike,
} from '../utils/popoverPosition';
import { buildFallbackGradient, getPresetThumbnailUrl } from '../utils/thumbnails';

export interface PreviewPopoverItem {
  key: string;
  presetId: string;
  title: string;
  codeName: string;
  engine: EngineId;
  colorBack: string;
  colors: string[];
  thumbnailUrl?: string;
  isActive: boolean;
  isFavorited: boolean;
  isModified: boolean;
  anchorRect: RectLike;
  containerRect?: RectLike | null;
}

interface PresetPreviewPopoverProps {
  item: PreviewPopoverItem | null;
}

const POPOVER_ESTIMATED_HEIGHT = 278;

export function PresetPreviewPopover({ item }: PresetPreviewPopoverProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);

  const src = item ? item.thumbnailUrl || getPresetThumbnailUrl(item.presetId) : null;

  useEffect(() => {
    setFailedSrc(null);
  }, [src]);

  useEffect(() => {
    if (!item) {
      setEntered(false);
      return;
    }
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [item?.key]);

  if (!item || typeof document === 'undefined') return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const popWidth = Math.min(360, vw - 24);

  const pos = computePreviewPopoverPosition(
    item.anchorRect,
    { width: popWidth, height: POPOVER_ESTIMATED_HEIGHT },
    { width: vw, height: vh },
    12,
    item.containerRect
  );

  const engineLabel = ENGINE_META[item.engine]?.label ?? item.engine;
  const showImage = Boolean(src && failedSrc !== src);
  const fallbackStyle = {
    background: buildFallbackGradient(item.colorBack, item.colors),
  };

  const statusBadge = item.isActive
    ? { text: '当前使用', cls: 'border-[#60A5FA]/45 bg-[#3B82F6]/20 text-blue-200' }
    : item.isFavorited
      ? { text: '已收藏', cls: 'border-amber-400/35 bg-amber-500/15 text-amber-200' }
      : item.isModified
        ? { text: '已调参', cls: 'border-sky-400/35 bg-sky-500/15 text-sky-200' }
        : null;

  return createPortal(
    <div
      role="tooltip"
      data-testid="preset-preview-popover"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        width: `${popWidth}px`,
      }}
      className={`studio-glass-popover pointer-events-none fixed z-[60] rounded-2xl p-2 text-slate-100 transition-all duration-[140ms] ease-out ${
        entered ? 'scale-100 opacity-100' : 'scale-[0.97] opacity-0'
      }`}
    >
      {/* Large crisp 16:9 preview frame */}
      <div
        className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-[#090E18]"
        style={fallbackStyle}
      >
        {showImage && src && (
          <img
            src={src}
            alt={item.title}
            decoding="async"
            onError={() => setFailedSrc(src)}
            className="h-full w-full object-cover"
          />
        )}
      </div>

      {/* Clean 2-row compact metadata footer */}
      <div className="mt-2 px-1 pb-0.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {item.isFavorited && (
              <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-300" />
            )}
            <span className="truncate text-[13px] font-semibold tracking-tight text-slate-100">
              {item.title}
            </span>
          </div>
          <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-slate-300">
            {engineLabel}
          </span>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-mono-num truncate text-[11px] text-slate-400">
              {item.codeName}
            </span>
            <span className="flex shrink-0 items-center -space-x-1">
              {item.colors.slice(0, 5).map((hex, idx) => (
                <span
                  key={`${hex}-${idx}`}
                  className="h-2.5 w-2.5 rounded-full ring-1 ring-[#090E18]/90"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {statusBadge && (
              <span
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${statusBadge.cls}`}
              >
                {statusBadge.text}
              </span>
            )}
            <span className="text-[10.5px] text-slate-400/80">
              {item.isActive ? '当前正在播放' : '点击切换壁纸'}
            </span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
