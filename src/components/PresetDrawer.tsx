import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Pencil,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_PRESETS,
  DYNAMIC_PRESETS,
  PRESET_BY_ID,
  STATIC_WALLPAPER_PRESETS,
  type PrimaryCategory,
  type WallpaperPreset,
} from '../data/presets';
import {
  filterPresetsForDrawer,
  formatDrawerFooterSummary,
  getDynamicEngineTabs,
  getFavoriteCardBadge,
  getStaticSubCategories,
  shouldShowStaticSubCategoryRow,
  type DynamicEngineFilter,
  type StaticSubCategoryFilter,
} from '../utils/hierarchy';
import type { FavoriteRecipe, WallpaperTuningState } from '../utils/storage';
import {
  buildFallbackGradient,
  buildThumbnailRetrySrc,
  getPresetThumbnailUrl,
  nextThumbnailRetryAction,
} from '../utils/thumbnails';

export type DrawerPrimaryTab = PrimaryCategory;

interface PresetDrawerProps {
  isOpen: boolean;
  initialCategory: DrawerPrimaryTab;
  activeViewMode: 'preset' | 'favorites';
  activePresetId: string;
  activeFavoriteId: string | null;
  presetStates: Record<string, WallpaperTuningState>;
  favorites: FavoriteRecipe[];
  onSelectPresetIndex: (index: number) => void;
  onSelectFavorite: (favoriteId: string) => void;
  onRenameFavorite: (favoriteId: string, title: string) => void;
  onDuplicateFavorite: (favoriteId: string) => void;
  onDeleteFavorite: (favoriteId: string) => void;
  onExportFavorites: () => void;
  onImportFavorites: (rawJson: string) => { count: number; error?: string };
  onResetAllPresets: () => void;
  onClose: () => void;
}

const DYNAMIC_ENGINE_TABS = getDynamicEngineTabs();
const STATIC_SUB_CATEGORIES = getStaticSubCategories(STATIC_WALLPAPER_PRESETS);
const SHOW_STATIC_SUB_ROW = shouldShowStaticSubCategoryRow(STATIC_WALLPAPER_PRESETS);

function ThumbnailImage({
  src,
  alt,
  colorBack,
  colors,
}: {
  src: string;
  alt: string;
  colorBack: string;
  colors: string[];
}) {
  const [attempt, setAttempt] = useState(0);
  const [waitingRetry, setWaitingRetry] = useState(false);
  const [failed, setFailed] = useState(false);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setAttempt(0);
    setWaitingRetry(false);
    setFailed(false);
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [src]);

  const effectiveSrc = buildThumbnailRetrySrc(src, attempt);

  return (
    <div
      className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#090E18]"
      style={{ background: buildFallbackGradient(colorBack, colors) }}
    >
      {!failed && !waitingRetry && (
        <img
          key={`${src}#${attempt}`}
          src={effectiveSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => {
            if (retryTimerRef.current !== null) {
              window.clearTimeout(retryTimerRef.current);
              retryTimerRef.current = null;
            }
            setWaitingRetry(false);
            setFailed(false);
          }}
          onError={() => {
            const decision = nextThumbnailRetryAction(src, attempt);
            if (!decision.shouldRetry) {
              setWaitingRetry(false);
              setFailed(true);
              return;
            }
            setWaitingRetry(true);
            if (retryTimerRef.current !== null) {
              window.clearTimeout(retryTimerRef.current);
            }
            retryTimerRef.current = window.setTimeout(() => {
              retryTimerRef.current = null;
              setAttempt(decision.nextAttempt);
              setWaitingRetry(false);
            }, decision.delayMs);
          }}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
        />
      )}
    </div>
  );
}

export function PresetDrawer({
  isOpen,
  initialCategory,
  activeViewMode,
  activePresetId,
  activeFavoriteId,
  presetStates,
  favorites,
  onSelectPresetIndex,
  onSelectFavorite,
  onRenameFavorite,
  onDuplicateFavorite,
  onDeleteFavorite,
  onExportFavorites,
  onImportFavorites,
  onResetAllPresets,
  onClose,
}: PresetDrawerProps) {
  const [primaryTab, setPrimaryTab] = useState<DrawerPrimaryTab>(initialCategory);
  const [dynamicEngineFilter, setDynamicEngineFilter] =
    useState<DynamicEngineFilter>('all');
  const [staticSubCategoryFilter, setStaticSubCategoryFilter] =
    useState<StaticSubCategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPrimaryTab(initialCategory);
      setDynamicEngineFilter('all');
      setStaticSubCategoryFilter('all');
      setQuery('');
      setConfirmResetAll(false);
      setRenamingId(null);
      setFeedback(null);
      const timer = window.setTimeout(() => {
        activeItemRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, initialCategory]);

  // Auto-cancel two-step confirmation after 4s
  useEffect(() => {
    if (!confirmResetAll) return;
    const t = window.setTimeout(() => setConfirmResetAll(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmResetAll]);

  const modifiedCount = Object.keys(presetStates).length;
  const favoritedPresetIds = useMemo(
    () => new Set(favorites.map((f) => f.presetId)),
    [favorites]
  );

  const groupedPresets = useMemo(() => {
    if (primaryTab === 'favorites') return [];
    const matched = filterPresetsForDrawer({
      primaryTab,
      dynamicEngine: dynamicEngineFilter,
      staticSubCategory: staticSubCategoryFilter,
      query,
    });
    const groups: Array<{
      group: string;
      items: Array<{ preset: WallpaperPreset; globalIndex: number }>;
    }> = [];
    const groupMap = new Map<
      string,
      Array<{ preset: WallpaperPreset; globalIndex: number }>
    >();

    for (const entry of matched) {
      let list = groupMap.get(entry.preset.group);
      if (!list) {
        list = [];
        groupMap.set(entry.preset.group, list);
        groups.push({ group: entry.preset.group, items: list });
      }
      list.push(entry);
    }

    return groups;
  }, [primaryTab, dynamicEngineFilter, staticSubCategoryFilter, query]);

  const filteredFavorites = useMemo(() => {
    if (primaryTab !== 'favorites') return [];
    const q = query.trim().toLowerCase();
    if (!q) return favorites;
    return favorites.filter((fav) => {
      const base = PRESET_BY_ID[fav.presetId];
      const extra =
        base?.engine === 'static'
          ? `${base.subtitle ?? ''} ${base.subCategory ?? ''} ${(base.searchKeywords ?? []).join(' ')}`
          : '';
      const hay = `${fav.title} ${fav.engine} ${base?.codeName ?? ''} ${base?.label ?? ''} ${extra}`.toLowerCase();
      return hay.includes(q);
    });
  }, [primaryTab, favorites, query]);

  const totalMatches =
    primaryTab === 'favorites'
      ? filteredFavorites.length
      : groupedPresets.reduce((sum, g) => sum + g.items.length, 0);

  const showSecondaryRow =
    primaryTab === 'dynamic' ||
    (primaryTab === 'static' && SHOW_STATIC_SUB_ROW);

  if (!isOpen) return null;

  const commitRename = (id: string) => {
    if (renameDraft.trim()) {
      onRenameFavorite(id, renameDraft.trim());
    }
    setRenamingId(null);
  };

  const footerSummary = formatDrawerFooterSummary({
    primaryTab,
    dynamicEngine: dynamicEngineFilter,
    staticSubCategory: staticSubCategoryFilter,
    count: totalMatches,
    modifiedCount: primaryTab === 'dynamic' ? modifiedCount : 0,
  });

  return (
    <>
      <div
        aria-hidden="true"
        onPointerDown={() => {
          onClose();
        }}
        className="fixed inset-0 z-30 bg-transparent"
      />

      <section
        role="dialog"
        aria-label="预设快选抽屉"
        data-testid="preset-drawer"
        className="studio-glass-drawer animate-[helperGuideIn_150ms_cubic-bezier(0.16,1,0.3,1)] fixed inset-x-0 bottom-[104px] z-40 mx-auto flex max-h-[64vh] w-[min(860px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl text-slate-100"
      >
        {/* Row 1: Strictly 3 primary tabs + search + reset-all + close */}
        <div
          data-testid="drawer-primary-bar"
          className="flex flex-wrap items-center justify-between gap-2 bg-white/[0.03] px-3.5 py-2.5"
        >
          <div
            className="flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label="按大类筛选"
          >
            <button
              type="button"
              role="tab"
              data-testid="drawer-primary-tab-dynamic"
              aria-selected={primaryTab === 'dynamic'}
              onClick={() => {
                setPrimaryTab('dynamic');
              }}
              className={`cursor-pointer whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[12px] font-medium outline-none transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                primaryTab === 'dynamic'
                  ? 'bg-[#3B82F6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.4)]'
                  : 'text-slate-300/85 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              动态壁纸{' '}
              <span
                className={`font-mono-num ${
                  primaryTab === 'dynamic' ? 'text-white/85' : 'text-slate-500'
                }`}
              >
                {DYNAMIC_PRESETS.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="drawer-primary-tab-static"
              aria-selected={primaryTab === 'static'}
              onClick={() => {
                setPrimaryTab('static');
              }}
              className={`cursor-pointer whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[12px] font-medium outline-none transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                primaryTab === 'static'
                  ? 'bg-[#3B82F6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.4)]'
                  : 'text-slate-300/85 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              静态壁纸{' '}
              <span
                className={`font-mono-num ${
                  primaryTab === 'static' ? 'text-white/85' : 'text-slate-500'
                }`}
              >
                {STATIC_WALLPAPER_PRESETS.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="drawer-primary-tab-favorites"
              aria-selected={primaryTab === 'favorites'}
              onClick={() => {
                setPrimaryTab('favorites');
              }}
              className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[12px] font-medium outline-none transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                primaryTab === 'favorites'
                  ? 'bg-[#3B82F6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.4)]'
                  : 'text-slate-300/85 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Star
                aria-hidden="true"
                className={`h-3 w-3 shrink-0 ${
                  primaryTab === 'favorites' && favorites.length > 0
                    ? 'fill-amber-300 text-amber-200'
                    : primaryTab === 'favorites'
                      ? 'fill-none text-white/90'
                      : 'fill-none text-slate-400'
                }`}
              />
              <span>收藏</span>
              <span
                className={`font-mono-num ${
                  primaryTab === 'favorites' ? 'text-white/85' : 'text-slate-500'
                }`}
              >
                {favorites.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                }}
                placeholder="筛选材质或名称..."
                aria-label="搜索预设"
                className="w-36 rounded-full bg-white/[0.06] py-1 pr-7 pl-8 text-[12px] text-slate-100 placeholder-slate-400/80 outline-none transition focus:w-44 focus:bg-white/[0.10] focus:ring-2 focus:ring-[#3B82F6]/60"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  aria-label="清空搜索"
                  className="absolute right-2 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border-0 text-slate-400 outline-none hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Two-step reset-all presets button (preserves favorites!) */}
            <button
              type="button"
              disabled={modifiedCount === 0}
              onClick={() => {
                if (!confirmResetAll) {
                  setConfirmResetAll(true);
                  return;
                }
                onResetAllPresets();
                setConfirmResetAll(false);
                setFeedback('已将全部预设恢复出厂默认（已保留所有收藏）');
              }}
              title={`将全部 ${ALL_PRESETS.length} 套壁纸恢复出厂默认，不会删除收藏`}
              className={`flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[11.5px] font-medium outline-none transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 disabled:cursor-not-allowed disabled:opacity-40 ${
                confirmResetAll
                  ? 'bg-amber-500/25 text-amber-100 ring-1 ring-amber-400/55'
                  : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{confirmResetAll ? '确认重置全部？' : '全部恢复默认'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
              }}
              title="关闭抽屉 (Esc)"
              aria-label="关闭抽屉"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 text-slate-400 outline-none transition hover:bg-white/[0.08] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Row 2: Data-driven secondary filter bar (shown for dynamic; shown for static only when >= 2 subCategories) */}
        {showSecondaryRow && (
          <div
            data-testid="drawer-secondary-bar"
            role="tablist"
            aria-label={
              primaryTab === 'dynamic' ? '按动态引擎筛选' : '按静态分类筛选'
            }
            className="flex flex-wrap items-center gap-1 bg-white/[0.02] px-3.5 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            {primaryTab === 'dynamic' ? (
              <>
                <button
                  type="button"
                  role="tab"
                  data-testid="drawer-engine-filter-all"
                  aria-selected={dynamicEngineFilter === 'all'}
                  onClick={() => setDynamicEngineFilter('all')}
                  className={`cursor-pointer whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[11.5px] font-medium outline-none transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                    dynamicEngineFilter === 'all'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                  }`}
                >
                  全部{' '}
                  <span
                    className={`font-mono-num ${
                      dynamicEngineFilter === 'all'
                        ? 'text-white/75'
                        : 'text-slate-500'
                    }`}
                  >
                    {DYNAMIC_PRESETS.length}
                  </span>
                </button>

                {DYNAMIC_ENGINE_TABS.map((eng) => {
                  const selected = dynamicEngineFilter === eng.id;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      role="tab"
                      data-testid={`drawer-engine-filter-${eng.id}`}
                      aria-selected={selected}
                      onClick={() => setDynamicEngineFilter(eng.id)}
                      className={`cursor-pointer whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[11.5px] font-medium outline-none transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                        selected
                          ? 'bg-white/[0.12] text-white'
                          : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                      }`}
                    >
                      {eng.label}{' '}
                      <span
                        className={`font-mono-num ${
                          selected ? 'text-white/75' : 'text-slate-500'
                        }`}
                      >
                        {eng.count}
                      </span>
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="tab"
                  data-testid="drawer-static-filter-all"
                  aria-selected={staticSubCategoryFilter === 'all'}
                  onClick={() => setStaticSubCategoryFilter('all')}
                  className={`cursor-pointer whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[11.5px] font-medium outline-none transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                    staticSubCategoryFilter === 'all'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                  }`}
                >
                  全部{' '}
                  <span
                    className={`font-mono-num ${
                      staticSubCategoryFilter === 'all'
                        ? 'text-white/75'
                        : 'text-slate-500'
                    }`}
                  >
                    {STATIC_WALLPAPER_PRESETS.length}
                  </span>
                </button>
                {STATIC_SUB_CATEGORIES.map((sub) => {
                  const selected = staticSubCategoryFilter === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      data-testid={`drawer-static-filter-${sub.id}`}
                      aria-selected={selected}
                      onClick={() => setStaticSubCategoryFilter(sub.id)}
                      className={`cursor-pointer whitespace-nowrap rounded-full border-0 px-2.5 py-1 text-[11.5px] font-medium outline-none transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                        selected
                          ? 'bg-white/[0.12] text-white'
                          : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                      }`}
                    >
                      {sub.label}{' '}
                      <span
                        className={`font-mono-num ${
                          selected ? 'text-white/75' : 'text-slate-500'
                        }`}
                      >
                        {sub.count}
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        )}

        {/* Favorites backup bar when viewing Favorites tab */}
        {primaryTab === 'favorites' && (
          <div className="flex items-center justify-between gap-2 bg-white/[0.02] px-3.5 py-2 text-[11.5px] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <span className="text-slate-400">
              每条收藏独立保存配色、色数、速度与开源参数，互不影响
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={favorites.length === 0}
                onClick={() => {
                  onExportFavorites();
                  setFeedback('已导出收藏 JSON 备份');
                }}
                className="flex cursor-pointer items-center gap-1 rounded-full border-0 bg-white/[0.06] px-2.5 py-0.5 text-slate-200 outline-none transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>导出 JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer items-center gap-1 rounded-full border-0 bg-white/[0.06] px-2.5 py-0.5 text-slate-200 outline-none transition hover:bg-white/[0.12]"
              >
                <Upload className="h-3 w-3" />
                <span>导入 JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  file.text().then((txt) => {
                    const res = onImportFavorites(txt);
                    setFeedback(
                      res.error
                        ? `导入失败：${res.error}`
                        : `成功导入 ${res.count} 条收藏配方`
                    );
                  });
                }}
              />
            </div>
          </div>
        )}

        {/* Content body: 16:9 thumbnail grid */}
        <div className="studio-scrollbar flex-1 overflow-y-auto px-3.5 py-3">
          {primaryTab === 'favorites' ? (
            filteredFavorites.length === 0 ? (
              <div
                data-testid="favorites-empty-state"
                className="py-10 text-center text-[12.5px] text-slate-400"
              >
                {favorites.length === 0
                  ? '暂无收藏配方 — 浏览动态或静态壁纸时，点击底部「★ 收藏」即可保存独立方案'
                  : `未找到匹配 “${query}” 的收藏`}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {filteredFavorites.map((fav) => {
                  const isActive =
                    activeViewMode === 'favorites' && fav.id === activeFavoriteId;
                  const dots = fav.state.colors.slice(0, 4);
                  const isEditing = renamingId === fav.id;
                  const thumbSrc = fav.thumbnailDataUrl || getPresetThumbnailUrl(fav.presetId);
                  const badgeLabel = getFavoriteCardBadge(fav.engine);

                  return (
                    <div
                      key={fav.id}
                      data-testid="favorite-card"
                      className={`group relative flex flex-col rounded-xl p-1.5 transition-all duration-150 ${
                        isActive
                          ? 'bg-[#3B82F6]/[0.18] text-white ring-1 ring-[#4F8FFF]/85 shadow-[0_4px_18px_rgba(59,130,246,0.22)]'
                          : 'bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex flex-col gap-1.5 p-1">
                          <ThumbnailImage
                            src={thumbSrc}
                            alt={fav.title}
                            colorBack={fav.state.colorBack}
                            colors={fav.state.colors}
                          />
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') commitRename(fav.id);
                                if (e.key === 'Escape') setRenamingId(null);
                              }}
                              aria-label="重命名收藏"
                              className="min-w-0 flex-1 rounded-md bg-[#0B1220] px-2 py-0.5 text-[11.5px] text-white outline-none ring-1 ring-[#3B82F6]/65"
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(fav.id)}
                              aria-label="确认重命名"
                              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-[#3B82F6] text-white outline-none"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            ref={isActive ? activeItemRef : undefined}
                            type="button"
                            onClick={() => onSelectFavorite(fav.id)}
                            className="flex w-full cursor-pointer flex-col border-0 text-left outline-none"
                          >
                            <div className="relative">
                              <ThumbnailImage
                                src={thumbSrc}
                                alt={fav.title}
                                colorBack={fav.state.colorBack}
                                colors={fav.state.colors}
                              />
                              <span
                                title="已收藏配方"
                                className="absolute top-1.5 left-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#090E18]/75 backdrop-blur-sm"
                              >
                                <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-300" />
                              </span>
                              <span
                                data-testid="favorite-card-badge"
                                className="absolute right-1.5 bottom-1.5 rounded-full bg-[#090E18]/75 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-200/90 backdrop-blur-sm"
                              >
                                {badgeLabel}
                              </span>
                            </div>

                            <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
                              <span className="flex shrink-0 items-center -space-x-1">
                                {dots.map((hex, i) => (
                                  <span
                                    key={`${hex}-${i}`}
                                    className="h-2 w-2 rounded-full ring-1 ring-[#090E18]/85"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </span>
                              <span className="truncate text-[11.5px] font-medium leading-tight">
                                {fav.title}
                              </span>
                            </div>
                          </button>

                          {/* Subtle hover action pills in top-right corner */}
                          <div className="absolute top-2.5 right-2.5 flex items-center gap-0.5 rounded-full bg-[#090E18]/85 p-0.5 opacity-0 shadow-lg backdrop-blur-md transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingId(fav.id);
                                setRenameDraft(fav.title);
                              }}
                              title="重命名"
                              aria-label="重命名收藏"
                              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border-0 text-slate-300 outline-none transition hover:bg-white/15 hover:text-white"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDuplicateFavorite(fav.id);
                              }}
                              title="复制配方"
                              aria-label="复制收藏"
                              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border-0 text-slate-300 outline-none transition hover:bg-white/15 hover:text-white"
                            >
                              <Copy className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteFavorite(fav.id);
                              }}
                              title="删除收藏"
                              aria-label="删除收藏"
                              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border-0 text-slate-300 outline-none transition hover:bg-rose-500/30 hover:text-rose-200"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : totalMatches === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-slate-400">
              未找到匹配 “{query}” 的壁纸预设
            </div>
          ) : (
            <div className="space-y-4">
              {groupedPresets.map(({ group, items }) => (
                <div key={group}>
                  <div className="mb-2 flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-medium tracking-wide text-slate-400">
                      {group}
                    </span>
                    <span className="font-mono-num text-[10.5px] text-slate-500">
                      {items.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                    {items.map(({ preset, globalIndex }) => {
                      const isActive =
                        activeViewMode === 'preset' && preset.id === activePresetId;
                      const saved = presetStates[preset.id];
                      const isFavorited = favoritedPresetIds.has(preset.id);
                      const displayColors = saved?.colors ?? preset.colors;
                      const displayBack = saved?.colorBack ?? preset.colorBack;
                      const dots = displayColors.slice(0, 4);
                      const thumbUrl = getPresetThumbnailUrl(preset.id);

                      return (
                        <button
                          key={preset.id}
                          ref={isActive ? activeItemRef : undefined}
                          type="button"
                          data-testid="preset-card"
                          data-preset-id={preset.id}
                          onClick={() => onSelectPresetIndex(globalIndex)}
                          className={`group flex cursor-pointer flex-col rounded-xl border-0 p-1.5 text-left outline-none transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70 ${
                            isActive
                              ? 'bg-[#3B82F6]/[0.18] text-white ring-1 ring-[#4F8FFF]/85 shadow-[0_4px_18px_rgba(59,130,246,0.22)]'
                              : 'bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                          }`}
                        >
                          <div className="relative">
                            <ThumbnailImage
                              src={thumbUrl}
                              alt={`${preset.codeName} · ${preset.label}`}
                              colorBack={displayBack}
                              colors={displayColors}
                            />

                            {/* Minimal top-right micro badges */}
                            {(isFavorited || saved) && (
                              <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                                {isFavorited && (
                                  <span
                                    title="已有收藏配方"
                                    className="flex h-4 w-4 items-center justify-center rounded-full bg-[#090E18]/75 backdrop-blur-sm"
                                  >
                                    <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-300" />
                                  </span>
                                )}
                                {saved && (
                                  <span
                                    title="已记忆自定义调试"
                                    className="flex items-center gap-1 rounded-full bg-[#090E18]/75 px-1.5 py-0.5 text-[9.5px] font-medium text-[#7CB0FF] backdrop-blur-sm"
                                  >
                                    <span className="h-1.5 w-1.5 rounded-full bg-[#60A5FA]" />
                                    已调
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
                            <span className="flex shrink-0 items-center -space-x-1">
                              {dots.map((hex, i) => (
                                <span
                                  key={`${hex}-${i}`}
                                  className="h-2 w-2 rounded-full ring-1 ring-[#090E18]/85"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </span>
                            <span className="truncate text-[11.5px] font-medium leading-tight">
                              {preset.label}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          data-testid="drawer-footer"
          className="flex items-center justify-between bg-white/[0.025] px-3.5 py-1.5 text-[11px] text-slate-400/80"
        >
          <span data-testid="drawer-footer-count" className="font-mono-num">
            {feedback || footerSummary}
          </span>
          <span>点击切换 · Esc 收起</span>
        </div>
      </section>
    </>
  );
}
