import { useCallback, useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Star } from 'lucide-react';
import {
  DYNAMIC_PRESETS,
  STATIC_WALLPAPER_PRESETS,
  type DynamicEngineId,
  type EngineId,
  type PrimaryCategory,
} from '../data/presets';
import { getDynamicEngineTabs } from '../utils/hierarchy';

const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 150;

interface TopBarProps {
  activeCategory: PrimaryCategory;
  activeEngine: EngineId;
  currentIndex: number; // 0-based within current primary category
  totalItems: number;
  favoritesCount: number;
  visible: boolean;
  hasOverlayOpen: boolean;
  lumenNativeUI: boolean;
  onSelectDynamicCategory: () => void;
  onSelectDynamicEngine: (engine: DynamicEngineId) => void;
  onSelectStaticCategory: () => void;
  onSelectFavoritesCategory: () => void;
  onToggleLumenNativeUI: () => void;
  onHoverActivity?: () => void;
}

const DYNAMIC_ENGINE_TABS = getDynamicEngineTabs();

const PRIMARY_PILL_BASE =
  'flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-0 [outline:0] focus:[outline:0] focus-visible:[outline:0] focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 px-2.5 py-1.5 text-[12.5px] font-medium transition-all duration-200';

const SECONDARY_PILL_BASE =
  'cursor-pointer whitespace-nowrap rounded-full border-0 [outline:0] focus:[outline:0] focus-visible:[outline:0] focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 px-2.5 py-1 text-[12px] font-medium transition-colors duration-150';

export function TopBar({
  activeCategory,
  activeEngine,
  currentIndex,
  totalItems,
  favoritesCount,
  visible,
  hasOverlayOpen,
  lumenNativeUI,
  onSelectDynamicCategory,
  onSelectDynamicEngine,
  onSelectStaticCategory,
  onSelectFavoritesCategory,
  onToggleLumenNativeUI,
  onHoverActivity,
}: TopBarProps) {
  const [engineTrayOpen, setEngineTrayOpen] = useState(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTrayTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeTrayImmediately = useCallback(() => {
    clearTrayTimers();
    setEngineTrayOpen(false);
  }, [clearTrayTimers]);

  const scheduleTrayOpen = useCallback(() => {
    if (hasOverlayOpen || !visible) return;
    onHoverActivity?.();
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (engineTrayOpen) return;
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setEngineTrayOpen(true);
    }, HOVER_OPEN_DELAY_MS);
  }, [hasOverlayOpen, visible, engineTrayOpen, onHoverActivity]);

  const scheduleTrayClose = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setEngineTrayOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, []);

  useEffect(() => {
    if (hasOverlayOpen || !visible) {
      closeTrayImmediately();
    }
  }, [hasOverlayOpen, visible, closeTrayImmediately]);

  useEffect(() => () => clearTrayTimers(), [clearTrayTimers]);

  const safeTotal = Math.max(0, totalItems);
  const displayIndex =
    safeTotal > 0 ? Math.min(safeTotal, Math.max(1, currentIndex + 1)) : 0;

  const isDynamicActive = activeCategory === 'dynamic';
  const isStaticActive = activeCategory === 'static';
  const isFavoritesActive = activeCategory === 'favorites';
  const showFilledStar = isFavoritesActive && favoritesCount > 0;

  return (
    <div
      data-testid="top-bar"
      className={`fixed top-5 left-5 z-30 flex flex-nowrap items-center gap-2 transition-all duration-300 sm:gap-2.5 ${
        visible
          ? 'translate-y-0 opacity-100'
          : '-translate-y-1.5 pointer-events-none opacity-0'
      }`}
    >
      {/* Strictly equal 3-pill primary category switcher */}
      <nav
        aria-label="壁纸大类与收藏切换"
        data-testid="top-bar-nav"
        className="studio-glass flex shrink-0 flex-nowrap items-center gap-0.5 rounded-full p-1"
      >
        {/* Primary 1: Dynamic Wallpapers + hover secondary engine tray */}
        <div
          className="relative"
          onMouseEnter={scheduleTrayOpen}
          onMouseLeave={scheduleTrayClose}
        >
          <button
            type="button"
            data-testid="primary-tab-dynamic"
            aria-pressed={isDynamicActive}
            aria-haspopup="menu"
            aria-expanded={engineTrayOpen}
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              closeTrayImmediately();
              onSelectDynamicCategory();
            }}
            className={`${PRIMARY_PILL_BASE} ${
              isDynamicActive
                ? 'bg-[#4F8FFF] text-[#F8FAFC] shadow-[0_2px_14px_rgba(59,130,246,0.45)]'
                : 'bg-transparent text-slate-300/90 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            <span>动态壁纸</span>
            <span
              className={`font-mono-num text-[11.5px] ${
                isDynamicActive ? 'text-white/85' : 'text-slate-400'
              }`}
            >
              {DYNAMIC_PRESETS.length}
            </span>
          </button>

          {/* Hover secondary engine floating capsule (8px below, zero border) */}
          {engineTrayOpen && !hasOverlayOpen && visible && (
            <div
              data-testid="dynamic-engine-tray-bridge"
              className="absolute top-full left-0 z-40 pt-2"
              onMouseEnter={scheduleTrayOpen}
              onMouseLeave={scheduleTrayClose}
            >
              <div
                role="menu"
                aria-label="动态壁纸引擎快切"
                data-testid="dynamic-engine-tray"
                className="studio-glass-popover animate-[helperGuideIn_150ms_cubic-bezier(0.16,1,0.3,1)] flex flex-nowrap items-center gap-0.5 rounded-full p-1"
              >
                {DYNAMIC_ENGINE_TABS.map((item) => {
                  const isEngineActive =
                    isDynamicActive && activeEngine === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-testid={`engine-tray-item-${item.id}`}
                      data-active={isEngineActive ? 'true' : 'false'}
                      onClick={(e) => {
                        if (e.detail > 0) e.currentTarget.blur();
                        closeTrayImmediately();
                        onSelectDynamicEngine(item.id);
                      }}
                      className={`${SECONDARY_PILL_BASE} ${
                        isEngineActive
                          ? 'bg-white/[0.12] text-white'
                          : 'bg-transparent text-slate-300/90 hover:bg-white/[0.07] hover:text-white'
                      }`}
                    >
                      {item.label}{' '}
                      <span
                        className={`font-mono-num text-[11px] ${
                          isEngineActive ? 'text-white/75' : 'text-slate-400'
                        }`}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Primary 2: Static Wallpapers */}
        <button
          type="button"
          data-testid="primary-tab-static"
          aria-pressed={isStaticActive}
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            closeTrayImmediately();
            onSelectStaticCategory();
          }}
          className={`${PRIMARY_PILL_BASE} ${
            isStaticActive
              ? 'bg-[#4F8FFF] text-[#F8FAFC] shadow-[0_2px_14px_rgba(59,130,246,0.45)]'
              : 'bg-transparent text-slate-300/90 hover:bg-white/[0.07] hover:text-white'
          }`}
        >
          <span>静态壁纸</span>
          <span
            className={`font-mono-num text-[11.5px] ${
              isStaticActive ? 'text-white/85' : 'text-slate-400'
            }`}
          >
            {STATIC_WALLPAPER_PRESETS.length}
          </span>
        </button>

        {/* Primary 3: Favorites */}
        <button
          type="button"
          data-testid="primary-tab-favorites"
          aria-label="查看我的收藏"
          aria-pressed={isFavoritesActive}
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            closeTrayImmediately();
            onSelectFavoritesCategory();
          }}
          className={`${PRIMARY_PILL_BASE} ${
            isFavoritesActive
              ? 'bg-[#4F8FFF] text-[#F8FAFC] shadow-[0_2px_14px_rgba(59,130,246,0.45)]'
              : 'bg-transparent text-slate-300/90 hover:bg-white/[0.07] hover:text-white'
          }`}
        >
          <Star
            aria-hidden="true"
            className={`h-3.5 w-3.5 shrink-0 ${
              showFilledStar
                ? 'fill-amber-300 text-amber-200'
                : isFavoritesActive
                  ? 'fill-none text-white/90'
                  : 'fill-none text-slate-400'
            }`}
          />
          <span>收藏</span>
          <span
            className={`font-mono-num text-[11.5px] ${
              isFavoritesActive ? 'text-white/85' : 'text-slate-400'
            }`}
          >
            {favoritesCount}
          </span>
        </button>
      </nav>

      {/* Primary-category scoped index capsule */}
      <div
        data-testid="top-bar-counter"
        aria-label="当前预设序号"
        className="studio-glass font-mono-num flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-2 text-[12.5px] tracking-tight"
      >
        {isFavoritesActive && (
          <Star
            aria-hidden="true"
            className="mr-0.5 h-3 w-3 fill-amber-400 text-amber-300"
          />
        )}
        <span className="font-medium text-slate-100">{displayIndex}</span>
        <span className="text-slate-500">/</span>
        <span className="text-slate-400">{safeTotal}</span>
      </div>

      {/* Optional toggle for LUMEN's native studio controls */}
      {activeEngine === 'lumen' && (
        <button
          type="button"
          data-testid="lumen-native-toggle"
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            onToggleLumenNativeUI();
          }}
          title="切换 LUMEN 原生参数与导出面板"
          className={`studio-glass-interactive flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border-0 px-3 py-2 text-[12px] font-medium [outline:0] focus:[outline:0] focus-visible:[outline:0] focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
            lumenNativeUI
              ? 'bg-[#4F8FFF] text-[#F8FAFC]'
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
