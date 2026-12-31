import { SlidersHorizontal, Star } from 'lucide-react';
import { ENGINE_META, type EngineId } from '../data/presets';

interface TopBarProps {
  viewMode: 'preset' | 'favorites';
  activeEngine: EngineId;
  currentIndex: number; // 0-based
  totalItems: number;
  favoritesCount: number;
  visible: boolean;
  lumenNativeUI: boolean;
  onSelectEngine: (engine: EngineId) => void;
  onSelectFavorites: () => void;
  onToggleLumenNativeUI: () => void;
}

const ENGINE_ORDER: EngineId[] = ['paper', 'lumen', 'gradient', 'cosmos', 'static'];

export function TopBar({
  viewMode,
  activeEngine,
  currentIndex,
  totalItems,
  favoritesCount,
  visible,
  lumenNativeUI,
  onSelectEngine,
  onSelectFavorites,
  onToggleLumenNativeUI,
}: TopBarProps) {
  const digits = totalItems >= 100 ? 3 : 2;
  const paddedIndex = String(Math.max(1, currentIndex + 1)).padStart(digits, '0');
  const paddedTotal = String(Math.max(1, totalItems)).padStart(digits, '0');

  return (
    <div
      data-testid="top-bar"
      className={`fixed top-5 left-5 z-30 flex flex-nowrap items-center gap-2 transition-all duration-300 sm:gap-2.5 ${
        visible
          ? 'translate-y-0 opacity-100'
          : '-translate-y-1.5 pointer-events-none opacity-0'
      }`}
    >
      {/* Engine & Favorites segmented switcher */}
      <nav
        aria-label="壁纸引擎与收藏切换"
        className="studio-glass flex shrink-0 flex-nowrap items-center gap-0.5 rounded-full p-1"
      >
        {ENGINE_ORDER.map((engineId) => {
          const meta = ENGINE_META[engineId];
          const isActive = viewMode === 'preset' && activeEngine === engineId;
          return (
            <button
              key={engineId}
              type="button"
              data-testid={`engine-tab-${engineId}`}
              onClick={() => onSelectEngine(engineId)}
              className={`cursor-pointer whitespace-nowrap rounded-full px-2 py-1.5 text-[12px] font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 min-[1100px]:px-2.5 min-[1100px]:text-[12.5px] ${
                isActive
                  ? 'bg-[#4F8FFF] text-[#F8FAFC] shadow-[0_2px_14px_rgba(59,130,246,0.45)]'
                  : 'text-slate-300/90 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {meta.label}{' '}
              <span className={`max-[1240px]:hidden ${isActive ? 'text-white/90' : 'text-slate-400'}`}>
                ({meta.count})
              </span>
            </button>
          );
        })}

        <div className="mx-0.5 h-4 w-px shrink-0 bg-white/[0.08]" />

        <button
          type="button"
          onClick={onSelectFavorites}
          aria-label="查看我的收藏"
          className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2 py-1.5 text-[12px] font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 min-[1100px]:px-2.5 min-[1100px]:text-[12.5px] ${
            viewMode === 'favorites'
              ? 'bg-[#4F8FFF] text-[#F8FAFC] shadow-[0_2px_14px_rgba(59,130,246,0.45)]'
              : 'text-slate-300/90 hover:bg-white/[0.07] hover:text-white'
          }`}
        >
          <Star
            className={`h-3.5 w-3.5 ${
              viewMode === 'favorites'
                ? 'fill-amber-300 text-amber-200'
                : favoritesCount > 0
                  ? 'fill-amber-400/80 text-amber-300'
                  : 'text-slate-400'
            }`}
          />
          <span>
              收藏{' '}
            <span className={`max-[1240px]:hidden ${viewMode === 'favorites' ? 'text-white/90' : 'text-slate-400'}`}>
              ({favoritesCount})
            </span>
          </span>
        </button>
      </nav>

      {/* Preset / Favorite index badge */}
      <div
        aria-label="当前预设序号"
        className="studio-glass font-mono-num flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-2 text-[12px] tracking-tight min-[1100px]:px-3.5 min-[1100px]:text-[13px]"
      >
        {viewMode === 'favorites' && (
          <Star className="mr-0.5 h-3 w-3 fill-amber-400 text-amber-300" />
        )}
        <span className="font-medium text-slate-100">{paddedIndex}</span>
        <span className="text-slate-500">/</span>
        <span className="text-slate-400">{paddedTotal}</span>
      </div>

      {/* Optional toggle for LUMEN's native studio controls */}
      {activeEngine === 'lumen' && (
        <button
          type="button"
          onClick={onToggleLumenNativeUI}
          title="切换 LUMEN 原生参数与导出面板"
          className={`studio-glass-interactive flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-[12px] font-medium ${
            lumenNativeUI
              ? 'bg-[#3B82F6]/35 text-white ring-1 ring-[#60A5FA]/50'
              : 'text-slate-200 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{lumenNativeUI ? '隐藏 LUMEN 面板' : 'LUMEN 原生面板'}</span>
        </button>
      )}
    </div>
  );
}
