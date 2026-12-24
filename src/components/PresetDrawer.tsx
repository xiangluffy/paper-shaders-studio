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
  ENGINE_META,
  PRESET_BY_ID,
  type EngineId,
  type WallpaperPreset,
} from '../data/presets';
import type { FavoriteRecipe, WallpaperTuningState } from '../utils/storage';

export type DrawerFilterTab = 'all' | 'favorites' | EngineId;

interface PresetDrawerProps {
  isOpen: boolean;
  initialTab: DrawerFilterTab;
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

export function PresetDrawer({
  isOpen,
  initialTab,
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
  const [filterTab, setFilterTab] = useState<DrawerFilterTab>(initialTab);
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
      setFilterTab(initialTab);
      setQuery('');
      setConfirmResetAll(false);
      setRenamingId(null);
      setFeedback(null);
      const timer = window.setTimeout(() => {
        activeItemRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, initialTab]);

  // Auto-cancel two-step confirmation after 4s
  useEffect(() => {
    if (!confirmResetAll) return;
    const t = window.setTimeout(() => setConfirmResetAll(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmResetAll]);

  const modifiedCount = Object.keys(presetStates).length;

  const filterTabs: Array<{ id: DrawerFilterTab; label: string; count: number }> = [
    { id: 'paper', label: 'Paper', count: ENGINE_META.paper.count },
    { id: 'lumen', label: 'LUMEN', count: ENGINE_META.lumen.count },
    { id: 'gradient', label: 'Gradient', count: ENGINE_META.gradient.count },
    { id: 'rain', label: '雨夜', count: ENGINE_META.rain.count },
    { id: 'cosmos', label: '深空', count: ENGINE_META.cosmos.count },
    { id: 'favorites', label: '★ 收藏', count: favorites.length },
    { id: 'all', label: '全部', count: ALL_PRESETS.length },
  ];

  const groupedPresets = useMemo(() => {
    if (filterTab === 'favorites') return [];
    const q = query.trim().toLowerCase();
    const groups: Array<{
      group: string;
      items: Array<{ preset: WallpaperPreset; globalIndex: number }>;
    }> = [];
    const groupMap = new Map<
      string,
      Array<{ preset: WallpaperPreset; globalIndex: number }>
    >();

    ALL_PRESETS.forEach((preset, globalIndex) => {
      if (filterTab !== 'all' && preset.engine !== filterTab) return;
      if (q) {
        const haystack = `${preset.codeName} ${preset.label} ${preset.group} ${preset.engine}`.toLowerCase();
        if (!haystack.includes(q)) return;
      }
      let list = groupMap.get(preset.group);
      if (!list) {
        list = [];
        groupMap.set(preset.group, list);
        groups.push({ group: preset.group, items: list });
      }
      list.push({ preset, globalIndex });
    });

    return groups;
  }, [filterTab, query]);

  const filteredFavorites = useMemo(() => {
    if (filterTab !== 'favorites') return [];
    const q = query.trim().toLowerCase();
    if (!q) return favorites;
    return favorites.filter((fav) => {
      const base = PRESET_BY_ID[fav.presetId];
      const hay = `${fav.title} ${fav.engine} ${base?.codeName ?? ''} ${base?.label ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [filterTab, favorites, query]);

  const totalMatches =
    filterTab === 'favorites'
      ? filteredFavorites.length
      : groupedPresets.reduce((sum, g) => sum + g.items.length, 0);

  if (!isOpen) return null;

  const commitRename = (id: string) => {
    if (renameDraft.trim()) {
      onRenameFavorite(id, renameDraft.trim());
    }
    setRenamingId(null);
  };

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-transparent"
      />

      <section
        role="dialog"
        aria-label="预设快选抽屉"
        className="studio-glass-drawer fixed bottom-[104px] left-1/2 z-40 flex max-h-[55vh] w-[min(760px,94vw)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl text-slate-100"
      >
        {/* Top bar: tabs + search + reset-all + close */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="按引擎筛选">
            {filterTabs.map((tab) => {
              const selected = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setFilterTab(tab.id)}
                  className={`cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium transition-all duration-150 ${
                    selected
                      ? 'bg-[#3B82F6] text-white shadow-[0_2px_10px_rgba(59,130,246,0.4)]'
                      : 'text-slate-300/85 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {tab.label}{' '}
                  <span className={selected ? 'text-white/85' : 'text-slate-500'}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选材质或名称..."
                aria-label="搜索预设"
                className="w-36 rounded-full border border-white/10 bg-white/[0.05] py-1 pr-7 pl-8 text-[12px] text-slate-100 placeholder-slate-400/80 outline-none transition focus:w-44 focus:border-[#3B82F6]/60 focus:bg-white/[0.08]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  aria-label="清空搜索"
                  className="absolute right-2 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-slate-400 hover:text-white"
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
              className={`flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                confirmResetAll
                  ? 'border-amber-400/60 bg-amber-500/25 text-amber-100'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{confirmResetAll ? '确认重置全部？' : '全部恢复默认'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              title="关闭抽屉 (Esc)"
              aria-label="关闭抽屉"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Favorites backup bar when viewing Favorites tab */}
        {filterTab === 'favorites' && (
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] bg-white/[0.02] px-3.5 py-2 text-[11.5px]">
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
                className="flex cursor-pointer items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-slate-200 transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3 w-3" />
                <span>导出 JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-slate-200 transition hover:bg-white/[0.12]"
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

        {/* Content body */}
        <div className="studio-scrollbar flex-1 overflow-y-auto px-3.5 py-3">
          {filterTab === 'favorites' ? (
            filteredFavorites.length === 0 ? (
              <div className="py-10 text-center text-[12.5px] text-slate-400">
                {favorites.length === 0
                  ? '暂无收藏配方 — 调好壁纸后点击底部「★ 收藏」即可保存独立方案'
                  : `未找到匹配 “${query}” 的收藏`}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filteredFavorites.map((fav) => {
                  const isActive =
                    activeViewMode === 'favorites' && fav.id === activeFavoriteId;
                  const base = PRESET_BY_ID[fav.presetId];
                  const dots = fav.state.colors.slice(0, 5);
                  const isEditing = renamingId === fav.id;

                  return (
                    <div
                      key={fav.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                        isActive
                          ? 'border-[#3B82F6]/70 bg-[#3B82F6]/20 text-white shadow-[0_0_0_1px_rgba(59,130,246,0.28)]'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-200 hover:border-white/15 hover:bg-white/[0.07]'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex flex-1 items-center gap-1.5">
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
                            className="flex-1 rounded-md border border-[#3B82F6]/60 bg-[#0B1220] px-2 py-0.5 text-[12px] text-white outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(fav.id)}
                            aria-label="确认重命名"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-[#3B82F6] text-white"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          ref={isActive ? activeItemRef : undefined}
                          type="button"
                          onClick={() => onSelectFavorite(fav.id)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                        >
                          <span className="flex shrink-0 items-center -space-x-1">
                            {dots.map((hex, i) => (
                              <span
                                key={`${hex}-${i}`}
                                className="h-2.5 w-2.5 rounded-full ring-1 ring-[#090E18]/80"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 truncate text-[12px] font-medium">
                              <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-300" />
                              <span className="truncate">{fav.title}</span>
                            </div>
                            <div className="font-mono-num truncate text-[10.5px] text-slate-400">
                              {base?.codeName ?? fav.engine} · {fav.state.colorCount}色 · {fav.state.speed.toFixed(1)}x
                            </div>
                          </div>
                        </button>
                      )}

                      {!isEditing && (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(fav.id);
                              setRenameDraft(fav.title);
                            }}
                            title="重命名"
                            aria-label="重命名收藏"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateFavorite(fav.id)}
                            title="复制配方"
                            aria-label="复制收藏"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFavorite(fav.id)}
                            title="删除收藏"
                            aria-label="删除收藏"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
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
            <div className="space-y-3.5">
              {groupedPresets.map(({ group, items }) => (
                <div key={group}>
                  <div className="mb-1.5 flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-medium tracking-wide text-slate-400">
                      {group}
                    </span>
                    <span className="font-mono-num text-[10.5px] text-slate-500">
                      {items.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {items.map(({ preset, globalIndex }) => {
                      const isActive =
                        activeViewMode === 'preset' && preset.id === activePresetId;
                      const saved = presetStates[preset.id];
                      const dots = (saved?.colors ?? preset.colors).slice(0, 4);
                      return (
                        <button
                          key={preset.id}
                          ref={isActive ? activeItemRef : undefined}
                          type="button"
                          onClick={() => onSelectPresetIndex(globalIndex)}
                          className={`group flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 ${
                            isActive
                              ? 'border-[#3B82F6]/70 bg-[#3B82F6]/20 text-white shadow-[0_0_0_1px_rgba(59,130,246,0.28)]'
                              : 'border-white/[0.07] bg-white/[0.03] text-slate-200 hover:border-white/15 hover:bg-white/[0.07] hover:text-white'
                          }`}
                        >
                          <span className="flex shrink-0 items-center -space-x-1">
                            {dots.map((hex, i) => (
                              <span
                                key={`${hex}-${i}`}
                                className="h-2.5 w-2.5 rounded-full ring-1 ring-[#090E18]/80"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                          <span className="truncate text-[12px] font-medium leading-tight">
                            {preset.label}
                          </span>
                          {saved && (
                            <span
                              title="已记忆自定义调试"
                              className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#60A5FA]"
                            />
                          )}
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
        <div className="flex items-center justify-between border-t border-white/[0.06] px-3.5 py-1.5 text-[11px] text-slate-400/80">
          <span className="font-mono-num">
            {feedback ||
              (filterTab === 'favorites'
                ? `共 ${totalMatches} 条收藏`
                : `共 ${totalMatches} 套预设 · 已调参 ${modifiedCount} 套`)}
          </span>
          <span>点击即时预览 · Esc 或点击空白收起</span>
        </div>
      </section>
    </>
  );
}
