import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomDock } from './components/BottomDock';
import { ExportPopover, type ExportPopoverTab } from './components/ExportPopover';
import { HelperGuideModal } from './components/HelperGuideModal';
import { ImagePalettePopover } from './components/ImagePalettePopover';
import { ParamInspector } from './components/ParamInspector';
import { PresetDrawer, type DrawerPrimaryTab } from './components/PresetDrawer';
import { TopBar } from './components/TopBar';
import { WallpaperStage, type WallpaperStageHandle } from './components/WallpaperStage';
import { ImagePlus, Monitor } from 'lucide-react';
import {
  analyzeImageFile,
  applyImagePaletteWithCapability,
  type ImagePaletteAnalysis,
  type ImagePaletteMode,
} from './utils/imagePalette';
import {
  ALL_PRESETS,
  DYNAMIC_PRESETS,
  ENGINE_META,
  PRESET_BY_ID,
  PRESET_INDEX_BY_ID,
  STATIC_WALLPAPER_PRESETS,
  generateHarmoniousPalette,
  getPresetDisplayTitle,
  isStaticPreset,
  resizePalette,
  type DynamicEngineId,
  type LumenPreset,
} from './data/presets';
import {
  getCategoryPosition,
  getPrimaryCategory,
  stepWithinPrimaryCategory,
} from './utils/hierarchy';
import {
  capturePngFrame,
  computeLoopCycleDuration,
  exportStaticWallpaperPng,
  resolveRecommendedResolution,
  startLoopVideoRecording,
  triggerDownload,
  type ExportProgress,
  type ExportResolution,
  type VideoRecorderController,
} from './utils/exporter';
import { createExportSource } from './utils/render-source';
import { captureCanvasThumbnailDataUrl } from './utils/thumbnails';
import {
  UNSUPPORTED_MAC_STATUS,
  fetchMacWallpaperStatus,
  sendMacWallpaperControl,
  setMacLaunchAtLogin,
  uploadMacLiveWallpaper,
  uploadMacStaticWallpaper,
  requestHelperPairing,
  pollHelperPairingStatus,
  cancelHelperPairing,
  detectHelperPlatform,
  getHelperDownloadUrl,
  wakeHelper,
  type MacWallpaperStatus,
} from './utils/macosWallpaper';
import { isolatesCanvasShortcuts } from './utils/shortcuts';
import { HELPER_VERSION, isHelperVersionStale } from './helperProtocol';
import {
  deleteFavoriteRecipe,
  duplicateFavoriteRecipe,
  exportFavoritesJson,
  findMatchingFavorite,
  getDefaultTuningState,
  importFavoritesJson,
  isTuningStateModified,
  loadStudioStorage,
  renameFavoriteRecipe,
  resetAllPresetsTuning,
  resetFavoriteRecipeToDefault,
  resetPresetTuning,
  saveStudioStorage,
  toggleFavoriteRecipe,
  updateFavoriteRecipeState,
  updatePresetTuning,
  type StudioStorageV2,
  type WallpaperTuningState,
} from './utils/storage';

const HUD_IDLE_MS = 3000;

export default function App() {
  const stageRef = useRef<WallpaperStageHandle | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<VideoRecorderController | null>(null);

  // Full V2 persisted store (auto-remembers all 126 presets' last tuning + independent favorites + session)
  const [store, setStore] = useState<StudioStorageV2>(() => loadStudioStorage());

  // Persist every store update silently to localStorage
  useEffect(() => {
    saveStudioStorage(store);
  }, [store]);

  const { viewMode, activePresetId, activeFavoriteId, resolution, resolutionManual } = store.session;

  const activeFavorite = useMemo(
    () =>
      viewMode === 'favorites'
        ? store.favorites.find((f) => f.id === activeFavoriteId) ?? store.favorites[0] ?? null
        : null,
    [viewMode, store.favorites, activeFavoriteId]
  );

  const effectiveViewMode: 'preset' | 'favorites' = activeFavorite ? 'favorites' : 'preset';

  const preset = useMemo(() => {
    const id = activeFavorite ? activeFavorite.presetId : activePresetId;
    return PRESET_BY_ID[id] ?? ALL_PRESETS[0];
  }, [activeFavorite, activePresetId]);

  const activeTuning: WallpaperTuningState = useMemo(() => {
    if (activeFavorite) {
      return activeFavorite.state;
    }
    return store.presetStates[preset.id] ?? getDefaultTuningState(preset);
  }, [activeFavorite, store.presetStates, preset]);

  const defaultTuning = useMemo(() => getDefaultTuningState(preset), [preset]);

  const hasColorOverride = useMemo(() => {
    if (activeTuning.colorCount !== defaultTuning.colorCount) return true;
    if (activeTuning.colorBack.toLowerCase() !== defaultTuning.colorBack.toLowerCase()) return true;
    if (activeTuning.colors.length !== defaultTuning.colors.length) return true;
    return activeTuning.colors.some(
      (c, i) => c.toLowerCase() !== defaultTuning.colors[i]?.toLowerCase()
    );
  }, [activeTuning, defaultTuning]);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );

  // HUD, Drawer, ParamInspector & Export Popover state
  const [hudFocused, setHudFocused] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialCategory, setDrawerInitialCategory] = useState<DrawerPrimaryTab>('dynamic');
  const [paramOpen, setParamOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [imagePaletteOpen, setImagePaletteOpen] = useState(false);
  const [helperGuideOpen, setHelperGuideOpen] = useState(false);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [shortcutHover, setShortcutHover] = useState(false);
  const [shortcutDismissed, setShortcutDismissed] = useState(false);
  const [isDragOverImage, setIsDragOverImage] = useState(false);
  const [isExtractingImage, setIsExtractingImage] = useState(false);
  const [imageExtractError, setImageExtractError] = useState<string | null>(null);
  const [imageRef, setImageRef] = useState<{
    analysis: ImagePaletteAnalysis;
    previewUrl: string;
    fileName: string;
    mode: ImagePaletteMode;
    variantIndex: number;
    candidates: string[];
  } | null>(null);
  const imagePreviewUrlRef = useRef<string | null>(null);
  const dragDepthRef = useRef(0);

  const [isRecording, setIsRecording] = useState(false);
  const [isCapturingPng, setIsCapturingPng] = useState(false);
  const [recordProgress, setRecordProgress] = useState<ExportProgress | null>(null);
  const [exportStatus, setExportStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  // Native macOS static & live wallpaper bridge state
  const [macosStatus, setMacosStatus] = useState<MacWallpaperStatus>(UNSUPPORTED_MAC_STATUS);
  const [exportTab, setExportTab] = useState<ExportPopoverTab>('download');
  const macTabInitializedRef = useRef(false);
  const [displayTarget, setDisplayTarget] = useState<string>('all');
  const [isApplyingMacStatic, setIsApplyingMacStatic] = useState(false);
  const [isApplyingMacLive, setIsApplyingMacLive] = useState(false);
  const [macLiveStageText, setMacLiveStageText] = useState<string | null>(null);
  const [isControllingMac, setIsControllingMac] = useState(false);
  const [isTogglingLaunchAtLogin, setIsTogglingLaunchAtLogin] = useState(false);
  const [isPairingHelper, setIsPairingHelper] = useState(false);
  const pairingAbortRef = useRef<AbortController | null>(null);
  const macLiveAbortRef = useRef<AbortController | null>(null);
  const macOperationIdRef = useRef<string | null>(null);

  useEffect(() => {
    const stopPairingWhenHidden = () => {
      if (document.hidden) pairingAbortRef.current?.abort(new DOMException('Pairing page hidden', 'AbortError'));
    };
    document.addEventListener('visibilitychange', stopPairingWhenHidden);
    return () => document.removeEventListener('visibilitychange', stopPairingWhenHidden);
  }, []);

  const isExportBusy =
    isRecording || isCapturingPng || isApplyingMacStatic || isApplyingMacLive;
  const helperVersionStale = Boolean(isHelperVersionStale(macosStatus.version, HELPER_VERSION));
  const helperConnected = macosStatus.availability === 'available' && macosStatus.paired;
  const helperPlatformName = macosStatus.platform === 'win32' ? 'Windows' : 'macOS';
  const helperStateName = ({ idle: '空闲', running: '动态播放中', paused: '已暂停', uploading: '正在上传', applying: '正在应用', stopping: '正在停止', error: '需要处理错误' } as Record<string, string>)[macosStatus.state || 'idle'] || '状态待确认';

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[role="dialog"], [data-helper-controls]')) return;
      if (target instanceof Element && target.closest('[data-shortcut-fab]')) return;
      if (helperGuideOpen) setHelperGuideOpen(false);
      if (imagePaletteOpen && !isDragOverImage) setImagePaletteOpen(false);
      if (drawerOpen) setDrawerOpen(false);
      if (paramOpen) setParamOpen(false);
      if (exportOpen && !isExportBusy) setExportOpen(false);
      if (shortcutOpen || shortcutHover) {
        setShortcutOpen(false);
        setShortcutDismissed(true);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [helperGuideOpen, imagePaletteOpen, isDragOverImage, drawerOpen, paramOpen, exportOpen, shortcutOpen, shortcutHover, isExportBusy]);
  // LUMEN interactive states
  const [lumenNativeUI, setLumenNativeUI] = useState(false);
  const [lumenExportInteractive, setLumenExportInteractive] = useState(false);
  const [lumenNativeModified, setLumenNativeModified] = useState(false);

  const showToast = useCallback((text: string) => {
    setToastText(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastText(null), 1600);
  }, []);

  // Mutates ONLY the active target (isolated favorite in favorites mode, or presetStates[preset.id] in preset mode)
  const commitActiveTuning = useCallback(
    (updater: (prev: WallpaperTuningState) => WallpaperTuningState) => {
      setStore((prevStore) => {
        const curFav =
          prevStore.session.viewMode === 'favorites'
            ? prevStore.favorites.find((f) => f.id === prevStore.session.activeFavoriteId) ??
              prevStore.favorites[0] ??
              null
            : null;
        const targetPreset =
          PRESET_BY_ID[curFav ? curFav.presetId : prevStore.session.activePresetId] ??
          ALL_PRESETS[0];
        const currentState = curFav
          ? curFav.state
          : prevStore.presetStates[targetPreset.id] ?? getDefaultTuningState(targetPreset);
        const nextState = updater(currentState);
        if (curFav) {
          return updateFavoriteRecipeState(prevStore, curFav.id, nextState);
        }
        return updatePresetTuning(prevStore, targetPreset.id, nextState);
      });
    },
    []
  );

  // Bidirectional sync when editing parameters directly inside LUMEN's native rail UI
  useEffect(() => {
    if (preset.engine !== 'lumen') {
      setLumenNativeModified(false);
      return;
    }
    const timer = window.setInterval(() => {
      setLumenNativeModified(Boolean(stageRef.current?.isLumenModified()));
      if (!lumenNativeUI) return;
      const live = stageRef.current?.getLumenLiveState();
      if (!live) return;
      commitActiveTuning((prev) => {
        let changed = false;
        const nextParams = { ...prev.params };
        for (const [k, v] of Object.entries(live.params)) {
          if (k === 'loop') continue;
          const prevVal = nextParams[k];
          if (
            (typeof v === 'number' && typeof prevVal === 'number' && Math.abs(v - prevVal) > 0.001) ||
            (typeof v !== typeof prevVal) ||
            (typeof v !== 'number' && v !== prevVal)
          ) {
            nextParams[k] = v;
            changed = true;
          }
        }
        const nextColors = prev.colors.map((c, idx) => live.colors[idx] || c);
        if (nextColors.some((c, idx) => c.toLowerCase() !== prev.colors[idx]?.toLowerCase())) {
          changed = true;
        }
        const nextBg = live.bg || prev.colorBack;
        if (nextBg.toLowerCase() !== prev.colorBack.toLowerCase()) {
          changed = true;
        }
        return changed
          ? { ...prev, colors: nextColors, colorBack: nextBg, params: nextParams }
          : prev;
      });
    }, 320);
    return () => window.clearInterval(timer);
  }, [preset.engine, preset.id, lumenNativeUI, commitActiveTuning]);

  // Wake HUD and schedule 3s auto-hide
  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, HUD_IDLE_MS);
  }, []);

  useEffect(() => {
    wakeHud();
    const onActivity = () => wakeHud();
    window.addEventListener('mousemove', onActivity, { passive: true });
    window.addEventListener('mousedown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      window.removeEventListener('mousemove', onActivity);
      window.removeEventListener('mousedown', onActivity);
      window.removeEventListener('touchstart', onActivity);
    };
  }, [wakeHud]);

  // Probe native macOS wallpaper companion capability on mount & sync while popover is open
  const refreshMacosStatus = useCallback(async (signal?: AbortSignal) => {
    const status = await fetchMacWallpaperStatus(signal);
    if (signal?.aborted) return;
    setMacosStatus(status);
    if (status.supported && !macTabInitializedRef.current) {
      macTabInitializedRef.current = true;
      setExportTab('mac');
    }
    if (status.supported && status.displays.length > 0) {
      setDisplayTarget((prev) => {
        if (status.displays.length === 1) return 'all';
        if (prev === 'all' || prev === 'main') return prev;
        return status.displays.some((d) => d.id === prev) ? prev : 'all';
      });
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void refreshMacosStatus(ctrl.signal);
    return () => ctrl.abort();
  }, [refreshMacosStatus]);

  useEffect(() => {
    if (document.visibilityState !== 'visible' || (!exportOpen && !macosStatus.live?.running)) return;
    const ctrl = new AbortController();
    void refreshMacosStatus(ctrl.signal);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshMacosStatus();
    }, 2500);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
    };
  }, [exportOpen, macosStatus.live?.running, isPageVisible, refreshMacosStatus]);

  // Pause rendering when tab goes to background
  useEffect(() => {
    const onVisibility = () => {
      setIsPageVisible(document.visibilityState === 'visible');
      if (document.hidden) {
        macLiveAbortRef.current?.abort();
        recorderRef.current?.cancel();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      macLiveAbortRef.current?.abort();
      recorderRef.current?.cancel();
      if (imagePreviewUrlRef.current) {
        URL.revokeObjectURL(imagePreviewUrlRef.current);
        imagePreviewUrlRef.current = null;
      }
    };
  }, []);

  // Navigation helpers (strictly scoped within current primary category)
  const activeCategory = getPrimaryCategory(effectiveViewMode, preset);
  const categoryPosition = useMemo(
    () =>
      getCategoryPosition(
        effectiveViewMode,
        preset,
        store.favorites,
        activeFavorite?.id ?? null
      ),
    [effectiveViewMode, preset, store.favorites, activeFavorite?.id]
  );
  const currentFavoriteIndex = activeFavorite
    ? Math.max(0, store.favorites.findIndex((f) => f.id === activeFavorite.id))
    : 0;

  const lastDynamicPresetIdRef = useRef<string>(
    preset.engine !== 'static' ? preset.id : DYNAMIC_PRESETS[0].id
  );
  const lastStaticPresetIdRef = useRef<string>(
    preset.engine === 'static' ? preset.id : STATIC_WALLPAPER_PRESETS[0].id
  );
  const lastDynamicPresetByEngineRef = useRef<Record<DynamicEngineId, string>>({
    paper: ALL_PRESETS[ENGINE_META.paper.firstIndex].id,
    lumen: ALL_PRESETS[ENGINE_META.lumen.firstIndex].id,
    gradient: ALL_PRESETS[ENGINE_META.gradient.firstIndex].id,
    cosmos: ALL_PRESETS[ENGINE_META.cosmos.firstIndex].id,
  });

  useEffect(() => {
    if (effectiveViewMode !== 'preset') return;
    if (preset.engine === 'static') {
      lastStaticPresetIdRef.current = preset.id;
    } else {
      lastDynamicPresetIdRef.current = preset.id;
      lastDynamicPresetByEngineRef.current[preset.engine] = preset.id;
    }
  }, [effectiveViewMode, preset]);

  const switchToPresetIndex = useCallback(
    (nextIndex: number) => {
      if (recorderRef.current || isExportBusy) {
        setExportStatus({ type: 'error', text: '生成或应用壁纸期间保持当前预设固定；请先取消操作。' });
        return;
      }
      const total = ALL_PRESETS.length;
      const wrapped = ((nextIndex % total) + total) % total;
      const target = ALL_PRESETS[wrapped];
      setStore((prev) => ({
        ...prev,
        session: {
          ...prev.session,
          viewMode: 'preset',
          activePresetId: target.id,
        },
      }));
      setExportStatus(null);
      if (target.engine !== 'lumen') {
        setLumenNativeUI(false);
        setLumenExportInteractive(false);
      }
      if (target.engine === 'static') {
        setParamOpen(false);
        setImagePaletteOpen(false);
      }
      wakeHud();
    },
    [wakeHud, isExportBusy]
  );

  const switchToPresetId = useCallback(
    (presetId: string) => {
      const idx = PRESET_INDEX_BY_ID[presetId];
      switchToPresetIndex(idx ?? 0);
    },
    [switchToPresetIndex]
  );

  const openDrawerToCategory = useCallback(
    (category: DrawerPrimaryTab) => {
      setDrawerInitialCategory(category);
      setDrawerOpen(true);
      setHelperGuideOpen(false);
      setExportOpen(false);
      setParamOpen(false);
      setImagePaletteOpen(false);
      setShortcutOpen(false);
      wakeHud();
    },
    [wakeHud]
  );

  const switchToFavoriteId = useCallback(
    (favoriteId: string) => {
      if (recorderRef.current || isExportBusy) {
        setExportStatus({ type: 'error', text: '生成或应用壁纸期间保持当前壁纸固定；请先取消操作。' });
        return;
      }
      const targetFav = store.favorites.find((f) => f.id === favoriteId);
      if (!targetFav) return;
      const targetPreset = PRESET_BY_ID[targetFav.presetId];
      setStore((prev) => ({
        ...prev,
        session: {
          ...prev.session,
          viewMode: 'favorites',
          activeFavoriteId: targetFav.id,
          activePresetId: targetFav.presetId,
        },
      }));
      setExportStatus(null);
      if (targetPreset?.engine !== 'lumen') {
        setLumenNativeUI(false);
        setLumenExportInteractive(false);
      }
      if (targetPreset?.engine === 'static') {
        setParamOpen(false);
        setImagePaletteOpen(false);
      }
      wakeHud();
    },
    [store.favorites, wakeHud, isExportBusy]
  );

  const handleSelectDynamicCategory = useCallback(() => {
    if (activeCategory === 'dynamic') {
      openDrawerToCategory('dynamic');
      return;
    }
    switchToPresetId(lastDynamicPresetIdRef.current);
  }, [activeCategory, openDrawerToCategory, switchToPresetId]);

  const handleSelectDynamicEngine = useCallback(
    (engine: DynamicEngineId) => {
      if (activeCategory === 'dynamic' && preset.engine === engine) {
        wakeHud();
        return;
      }
      const targetId =
        lastDynamicPresetByEngineRef.current[engine] ??
        ALL_PRESETS[ENGINE_META[engine].firstIndex].id;
      switchToPresetId(targetId);
    },
    [activeCategory, preset.engine, switchToPresetId, wakeHud]
  );

  const handleSelectStaticCategory = useCallback(() => {
    if (activeCategory === 'static') {
      openDrawerToCategory('static');
      return;
    }
    switchToPresetId(lastStaticPresetIdRef.current);
  }, [activeCategory, openDrawerToCategory, switchToPresetId]);

  const handleSelectFavoritesCategory = useCallback(() => {
    if (store.favorites.length === 0 || activeCategory === 'favorites') {
      openDrawerToCategory('favorites');
      return;
    }
    const targetId =
      activeFavoriteId && store.favorites.some((f) => f.id === activeFavoriteId)
        ? activeFavoriteId
        : store.favorites[0].id;
    switchToFavoriteId(targetId);
  }, [
    store.favorites,
    activeCategory,
    activeFavoriteId,
    openDrawerToCategory,
    switchToFavoriteId,
  ]);

  const handlePrev = useCallback(() => {
    if (effectiveViewMode === 'favorites' && store.favorites.length > 0) {
      const n = store.favorites.length;
      const prevIdx = (currentFavoriteIndex - 1 + n) % n;
      switchToFavoriteId(store.favorites[prevIdx].id);
      return;
    }
    const prevPreset = stepWithinPrimaryCategory(preset.id, -1);
    switchToPresetId(prevPreset.id);
  }, [
    effectiveViewMode,
    store.favorites,
    currentFavoriteIndex,
    switchToFavoriteId,
    preset.id,
    switchToPresetId,
  ]);

  const handleNext = useCallback(() => {
    if (effectiveViewMode === 'favorites' && store.favorites.length > 0) {
      const n = store.favorites.length;
      const nextIdx = (currentFavoriteIndex + 1) % n;
      switchToFavoriteId(store.favorites[nextIdx].id);
      return;
    }
    const nextPreset = stepWithinPrimaryCategory(preset.id, 1);
    switchToPresetId(nextPreset.id);
  }, [
    effectiveViewMode,
    store.favorites,
    currentFavoriteIndex,
    switchToFavoriteId,
    preset.id,
    switchToPresetId,
  ]);

  useEffect(() => {
    const onLumenArrow = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 'LUMEN_ARROW_NAV') return;
      if (event.data.direction === 'prev') handlePrev();
      if (event.data.direction === 'next') handleNext();
    };
    window.addEventListener('message', onLumenArrow);
    return () => window.removeEventListener('message', onLumenArrow);
  }, [handlePrev, handleNext]);

  // Palette & Color Count controls
  const handleRandomizeColors = useCallback(() => {
    if (isExportBusy || preset.engine === 'static') return;
    const count = activeTuning.colorCount;
    const nextPalette = generateHarmoniousPalette(count);
    commitActiveTuning((prev) => ({
      ...prev,
      colors: nextPalette.colors,
      colorBack: preset.colorCapability.fixed
        ? nextPalette.colors[1] || nextPalette.colorBack
        : nextPalette.colorBack,
      colorCount: nextPalette.colors.length,
    }));
    wakeHud();
  }, [isExportBusy, preset.engine, activeTuning.colorCount, preset.colorCapability.fixed, commitActiveTuning, wakeHud]);

  const applyExtractedPalette = useCallback(
    (
      analysis: ImagePaletteAnalysis,
      desiredCount: number,
      mode: ImagePaletteMode,
      variantIndex: number
    ) => {
      const extracted = applyImagePaletteWithCapability(
        analysis,
        preset.colorCapability,
        desiredCount,
        mode,
        variantIndex
      );
      commitActiveTuning((prev) => ({
        ...prev,
        colors: extracted.colors,
        colorBack: preset.colorCapability.fixed
          ? extracted.colors[1] || extracted.colorBack
          : extracted.colorBack,
        colorCount: extracted.colors.length,
      }));
      return extracted;
    },
    [preset.colorCapability, commitActiveTuning]
  );

  const handleProcessImageFile = useCallback(
    async (file: File | Blob, sourceLabel: 'upload' | 'drop' | 'paste' = 'upload') => {
      if (isExportBusy) return;
      setImageExtractError(null);
      setIsExtractingImage(true);
      try {
        const { analysis, previewUrl } = await analyzeImageFile(file);
        if (imagePreviewUrlRef.current) {
          URL.revokeObjectURL(imagePreviewUrlRef.current);
        }
        imagePreviewUrlRef.current = previewUrl;

        const mode: ImagePaletteMode = imageRef?.mode ?? 'dark-studio';
        const extracted = applyExtractedPalette(analysis, activeTuning.colorCount, mode, 0);
        const fileName =
          'name' in file && typeof file.name === 'string' && file.name
            ? file.name
            : sourceLabel === 'paste'
              ? '剪贴板图片'
              : '参考图片';

        setImageRef({
          analysis,
          previewUrl,
          fileName,
          mode,
          variantIndex: 0,
          candidates: extracted.candidates,
        });
        setImagePaletteOpen(true);
        setDrawerOpen(false);
        setExportOpen(false);
        setParamOpen(false);
        showToast(
          sourceLabel === 'paste'
            ? `已从剪贴板图片提取 ${extracted.colors.length} 色`
            : `已从图片提取 ${extracted.colors.length} 色`
        );
        wakeHud();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '无法读取该图片';
        setImageExtractError(msg);
        setImagePaletteOpen(true);
        wakeHud();
      } finally {
        setIsExtractingImage(false);
      }
    },
    [
      isExportBusy,
      imageRef?.mode,
      applyExtractedPalette,
      activeTuning.colorCount,
      showToast,
      wakeHud,
    ]
  );

  const handleChangeImageMode = useCallback(
    (nextMode: ImagePaletteMode) => {
      if (isExportBusy) return;
      if (!imageRef) return;
      const extracted = applyExtractedPalette(
        imageRef.analysis,
        activeTuning.colorCount,
        nextMode,
        imageRef.variantIndex
      );
      setImageRef((prev) =>
        prev ? { ...prev, mode: nextMode, candidates: extracted.candidates } : prev
      );
      wakeHud();
    },
    [isExportBusy, imageRef, applyExtractedPalette, activeTuning.colorCount, wakeHud]
  );

  const handleNextImageVariant = useCallback(() => {
    if (isExportBusy || !imageRef) return;
    const nextVariant = imageRef.variantIndex + 1;
    const extracted = applyExtractedPalette(
      imageRef.analysis,
      activeTuning.colorCount,
      imageRef.mode,
      nextVariant
    );
    setImageRef((prev) =>
      prev ? { ...prev, variantIndex: nextVariant, candidates: extracted.candidates } : prev
    );
    wakeHud();
  }, [isExportBusy, imageRef, applyExtractedPalette, activeTuning.colorCount, wakeHud]);

  const handleReapplyImagePalette = useCallback(() => {
    if (isExportBusy || !imageRef) return;
    const extracted = applyExtractedPalette(
      imageRef.analysis,
      activeTuning.colorCount,
      imageRef.mode,
      imageRef.variantIndex
    );
    setImageRef((prev) =>
      prev ? { ...prev, candidates: extracted.candidates } : prev
    );
    showToast(`已按当前 ${extracted.colors.length} 色应用参考图配色`);
    wakeHud();
  }, [
    isExportBusy,
    imageRef,
    applyExtractedPalette,
    activeTuning.colorCount,
    showToast,
    wakeHud,
  ]);

  const handleClearImageRef = useCallback(() => {
    if (imagePreviewUrlRef.current) {
      URL.revokeObjectURL(imagePreviewUrlRef.current);
      imagePreviewUrlRef.current = null;
    }
    setImageRef(null);
    setImageExtractError(null);
    wakeHud();
  }, [wakeHud]);

  // Global drag-and-drop & clipboard paste (Cmd/Ctrl+V) image palette extraction
  useEffect(() => {
    if (preset.engine === 'static') {
      dragDepthRef.current = 0;
      setIsDragOverImage(false);
      return;
    }
    const hasFileTransfer = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (isExportBusy || !hasFileTransfer(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragOverImage(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (isExportBusy || !hasFileTransfer(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFileTransfer(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDragOverImage(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      dragDepthRef.current = 0;
      setIsDragOverImage(false);
      if (isExportBusy) return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      e.preventDefault();
      const imageFile = files.find((f) => f.type.startsWith('image/')) ?? files[0];
      void handleProcessImageFile(imageFile, 'drop');
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isExportBusy) return;
      const target = e.target as Element | null;
      if (target && target.closest('input,textarea,[contenteditable="true"]')) return;
      const items = Array.from(e.clipboardData?.items ?? []);
      const imgItem = items.find((item) => item.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      e.preventDefault();
      void handleProcessImageFile(file, 'paste');
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [preset.engine, isExportBusy, handleProcessImageFile]);

  const handleChangeColorCount = useCallback(
    (nextCount: number) => {
      if (isExportBusy) return;
      if (imagePaletteOpen && imageRef) {
        const extracted = applyExtractedPalette(
          imageRef.analysis,
          nextCount,
          imageRef.mode,
          imageRef.variantIndex
        );
        setImageRef((prev) =>
          prev ? { ...prev, candidates: extracted.candidates } : prev
        );
        wakeHud();
        return;
      }
      commitActiveTuning((prev) => {
        const resized = resizePalette(prev.colors, nextCount, preset.colorCapability);
        return {
          ...prev,
          colors: resized,
          colorCount: resized.length,
        };
      });
      wakeHud();
    },
    [
      isExportBusy,
      imagePaletteOpen,
      imageRef,
      applyExtractedPalette,
      preset.colorCapability,
      commitActiveTuning,
      wakeHud,
    ]
  );

  const handleChangeSingleColor = useCallback(
    (idx: number, hex: string) => {
      if (isExportBusy) return;
      commitActiveTuning((prev) => {
        const nextColors = prev.colors.slice();
        nextColors[idx] = hex;
        const nextBack =
          preset.colorCapability.fixed && idx === 1 ? hex : prev.colorBack;
        return {
          ...prev,
          colors: nextColors,
          colorBack: nextBack,
        };
      });
      wakeHud();
    },
    [isExportBusy, preset.colorCapability.fixed, commitActiveTuning, wakeHud]
  );

  const handleChangeSpeed = useCallback(
    (nextSpeed: number) => {
      if (isExportBusy) return;
      const clamped = Number(Math.max(0.1, Math.min(2.0, nextSpeed)).toFixed(1));
      commitActiveTuning((prev) => ({ ...prev, speed: clamped }));
      wakeHud();
    },
    [isExportBusy, commitActiveTuning, wakeHud]
  );

  const handleChangeParam = useCallback(
    (key: string, value: number | string | boolean) => {
      if (isExportBusy) return;
      commitActiveTuning((prev) => ({
        ...prev,
        params: {
          ...prev.params,
          [key]: value,
        },
      }));
      wakeHud();
    },
    [isExportBusy, commitActiveTuning, wakeHud]
  );

  const handleResetParamsOnly = useCallback(() => {
    if (isExportBusy) return;
    commitActiveTuning((prev) => ({
      ...prev,
      params: { ...defaultTuning.params },
    }));
    showToast('已重置当前开源参数');
    wakeHud();
  }, [isExportBusy, commitActiveTuning, defaultTuning.params, showToast, wakeHud]);

  const hasModifiedSettings =
    isTuningStateModified(preset, activeTuning) ||
    (preset.engine === 'lumen' && lumenNativeModified);

  // Restore defaults for current wallpaper (or current favorite's state) — NEVER deletes favorites!
  const handleResetDefaults = useCallback(() => {
    if (isExportBusy || !hasModifiedSettings) return;
    setStore((prev) => {
      if (effectiveViewMode === 'favorites' && activeFavorite) {
        return resetFavoriteRecipeToDefault(prev, activeFavorite.id);
      }
      return resetPresetTuning(prev, preset.id);
    });
    stageRef.current?.resetDefaults();
    setLumenNativeModified(false);
    showToast('已恢复出厂默认设置');
    wakeHud();
  }, [
    isExportBusy,
    hasModifiedSettings,
    effectiveViewMode,
    activeFavorite,
    preset.id,
    showToast,
    wakeHud,
  ]);

  const matchedFavorite = useMemo(
    () =>
      effectiveViewMode === 'favorites'
        ? activeFavorite
        : findMatchingFavorite(store.favorites, preset.id, activeTuning),
    [effectiveViewMode, activeFavorite, store.favorites, preset.id, activeTuning]
  );

  const isCurrentFavorited = Boolean(matchedFavorite);

  // Toggle favorite: exact match removes (unfavorite), unseen recipe saves a new isolated favorite (+ lightweight snapshot)
  const handleToggleFavorite = useCallback(() => {
    if (isExportBusy) return;
    const snapshot = captureCanvasThumbnailDataUrl(stageRef.current?.getSourceCanvas());
    setStore((prev) => {
      const curActiveFavId =
        prev.session.viewMode === 'favorites' ? prev.session.activeFavoriteId : null;
      const result = toggleFavoriteRecipe(
        prev,
        preset,
        activeTuning,
        curActiveFavId,
        snapshot
      );
      showToast(
        result.action === 'added'
          ? `已加入收藏：${result.recipe.title}`
          : '已取消收藏'
      );
      return result.data;
    });
    wakeHud();
  }, [isExportBusy, preset, activeTuning, showToast, wakeHud]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
    wakeHud();
  }, [wakeHud]);

  // Global keyboard shortcuts: ←/→, Space, F, R, P/K, Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (helperGuideOpen) {
          e.preventDefault();
          setHelperGuideOpen(false);
          wakeHud();
        } else if (imagePaletteOpen) {
          e.preventDefault();
          setImagePaletteOpen(false);
          wakeHud();
        } else if (paramOpen) {
          e.preventDefault();
          setParamOpen(false);
          wakeHud();
        } else if (drawerOpen) {
          e.preventDefault();
          setDrawerOpen(false);
          wakeHud();
        } else if (exportOpen) {
          e.preventDefault();
          setExportOpen(false);
          wakeHud();
        } else if (shortcutOpen) {
          e.preventDefault();
          setShortcutOpen(false);
          setShortcutDismissed(true);
          wakeHud();
        } else if (shortcutHover) {
          e.preventDefault();
          setShortcutDismissed(true);
          wakeHud();
        } else if (lumenNativeUI || lumenExportInteractive) {
          setLumenNativeUI(false);
          setLumenExportInteractive(false);
          wakeHud();
        }
        return;
      }

      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        isolatesCanvasShortcuts(e.target, e.key) ||
        exportOpen ||
        drawerOpen ||
        paramOpen ||
        imagePaletteOpen ||
        isExportBusy
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.code === 'Space') {
        if (preset.engine === 'static') return;
        e.preventDefault();
        setIsPlaying((v) => !v);
        wakeHud();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (e.key === 'r' || e.key === 'R') {
        if (preset.engine === 'static') return;
        e.preventDefault();
        handleRandomizeColors();
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        setDrawerInitialCategory(activeCategory);
        setDrawerOpen((v) => {
          const next = !v;
          if (next) {
            setHelperGuideOpen(false);
            setExportOpen(false);
            setParamOpen(false);
            setImagePaletteOpen(false);
            setShortcutOpen(false);
          }
          return next;
        });
        wakeHud();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isExportBusy,
    drawerOpen,
    paramOpen,
    imagePaletteOpen,
    helperGuideOpen,
    exportOpen,
    shortcutOpen,
    shortcutHover,
    lumenNativeUI,
    lumenExportInteractive,
    activeCategory,
    preset.engine,
    handlePrev,
    handleNext,
    handleToggleFullscreen,
    handleRandomizeColors,
    wakeHud,
  ]);

  // Speed-driven automatic natural loop cycle info
  const lumenBaseLoop =
    preset.engine === 'lumen'
      ? Number(activeTuning.params.loop ?? (preset as LumenPreset).lumenParams.loop ?? 7.5)
      : undefined;

  const cycleInfo = useMemo(
    () =>
      computeLoopCycleDuration({
        engine: preset.engine,
        speed: activeTuning.speed,
        defaultSpeed: preset.defaultSpeed,
        isPlaying,
        lumenBaseLoop,
        paperComponent: preset.engine === 'paper' ? preset.component : undefined,
      }),
    [preset, activeTuning.speed, isPlaying, lumenBaseLoop]
  );

  const handleChangeResolution = useCallback((res: ExportResolution) => {
    setStore((prev) => ({
      ...prev,
      session: { ...prev.session, resolution: res, resolutionManual: true },
    }));
  }, []);

  // Auto-match default resolution to target physical display width (> 1920 => 4K)
  // while never overwriting an explicit manual choice by the user.
  useEffect(() => {
    if (resolutionManual) return;
    const recommended = resolveRecommendedResolution({
      displays: macosStatus.displays,
      displayTarget,
    });
    if (recommended !== resolution) {
      setStore((prev) => {
        if (prev.session.resolutionManual || prev.session.resolution === recommended) {
          return prev;
        }
        return {
          ...prev,
          session: { ...prev.session, resolution: recommended, resolutionManual: false },
        };
      });
    }
  }, [resolutionManual, resolution, macosStatus.displays, displayTarget]);

  const displayTitle = activeFavorite
    ? activeFavorite.title
    : getPresetDisplayTitle(preset);

  const handleStartRecord = useCallback(async () => {
    if (isExportBusy) return;
    setExportStatus(null);
    setDrawerOpen(false);
    setParamOpen(false);
    setImagePaletteOpen(false);
    setIsRecording(true);
    setRecordProgress({
      ratio: 0,
      elapsedSec: 0,
      totalSec: cycleInfo.cycleSec,
      renderedFrames: 0,
      totalFrames: cycleInfo.totalFrames,
      mimeType: 'video/mp4',
      phase: 'preparing',
    });

    const controller = startLoopVideoRecording({
      acquireSource: (width, height) =>
        createExportSource(
          {
            preset,
            colors: activeTuning.colors,
            colorBack: activeTuning.colorBack,
            hasColorOverride,
            speed: cycleInfo.effectiveSpeed,
            customParams: activeTuning.params,
          },
          width,
          height
        ),
      speed: activeTuning.speed,
      defaultSpeed: preset.defaultSpeed,
      isPlaying,
      engine: preset.engine,
      paperComponent: preset.engine === 'paper' ? preset.component : undefined,
      lumenBaseLoop,
      presetSlug: activeFavorite ? activeFavorite.title : `${preset.codeName}-${preset.label}`,
      resolution,
      onProgress: (p) => setRecordProgress(p),
    });

    recorderRef.current = controller;

    try {
      const result = await controller.promise;
      const mb = (result.bytes / (1024 * 1024)).toFixed(1);
      setExportStatus({
        type: 'success',
        text: `已保存 ${result.filename} (${mb} MB · ${result.frames}帧)`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导出失败';
      setExportStatus({
        type: 'error',
        text: msg === 'CANCELLED' ? '导出已取消，未保存不完整文件。' : msg,
      });
    } finally {
      recorderRef.current = null;
      setIsRecording(false);
      setRecordProgress(null);
    }
  }, [
    isExportBusy,
    cycleInfo,
    preset,
    activeTuning,
    hasColorOverride,
    isPlaying,
    lumenBaseLoop,
    activeFavorite,
    resolution,
  ]);

  const handleCancelRecord = useCallback(() => {
    recorderRef.current?.cancel();
  }, []);

  const handleCapturePng = useCallback(async () => {
    if (isExportBusy) return;
    setExportStatus(null);
    setIsCapturingPng(true);
    try {
      const res = isStaticPreset(preset)
        ? await exportStaticWallpaperPng({
            imageSrc: preset.imageSrc,
            presetSlug: preset.id.replace(/^static-/, ''),
            resolution,
            download: true,
          })
        : await capturePngFrame({
            acquireSource: (width, height) =>
              createExportSource(
                {
                  preset,
                  colors: activeTuning.colors,
                  colorBack: activeTuning.colorBack,
                  hasColorOverride,
                  speed: activeTuning.speed,
                  customParams: activeTuning.params,
                },
                width,
                height
              ),
            time: stageRef.current?.currentTime(),
            speed: activeTuning.speed,
            engine: preset.engine,
            presetSlug: activeFavorite ? activeFavorite.title : `${preset.codeName}-${preset.label}`,
            resolution: '4k',
          });
      const mb = (res.bytes / (1024 * 1024)).toFixed(1);
      setExportStatus({
        type: 'success',
        text: `已保存 ${res.width}×${res.height} PNG (${mb} MB)`,
      });
    } catch (err) {
      setExportStatus({
        type: 'error',
        text: err instanceof Error ? err.message : '抓拍失败',
      });
    } finally {
      setIsCapturingPng(false);
    }
  }, [
    isExportBusy,
    preset,
    activeTuning,
    hasColorOverride,
    activeFavorite,
    resolution,
  ]);

  // One-click apply static wallpaper on macOS / Windows (supports both 1080p & 4K)
  const handleApplyMacStatic = useCallback(async () => {
    if (isExportBusy || !macosStatus.supported) return;
    setExportStatus(null);
    setDrawerOpen(false);
    setParamOpen(false);
    setImagePaletteOpen(false);
    setIsApplyingMacStatic(true);
    try {
      const res = isStaticPreset(preset)
        ? await exportStaticWallpaperPng({
            imageSrc: preset.imageSrc,
            presetSlug: preset.id.replace(/^static-/, ''),
            resolution,
            download: false,
          })
        : await capturePngFrame({
            acquireSource: (width, height) =>
              createExportSource(
                {
                  preset,
                  colors: activeTuning.colors,
                  colorBack: activeTuning.colorBack,
                  hasColorOverride,
                  speed: activeTuning.speed,
                  customParams: activeTuning.params,
                },
                width,
                height
              ),
            time: stageRef.current?.currentTime(),
            speed: activeTuning.speed,
            engine: preset.engine,
            presetSlug: activeFavorite ? activeFavorite.title : `${preset.codeName}-${preset.label}`,
            resolution,
            download: false,
          });
      const nextStatus = await uploadMacStaticWallpaper(res.blob, {
        target: displayTarget,
        presetTitle: displayTitle,
      });
      setMacosStatus(nextStatus);
      const osLabel = macosStatus.platform === 'win32' ? 'Windows' : 'Mac';
      setExportStatus({
        type: 'success',
        text: `已设为 ${osLabel} 静态壁纸 (${res.width}×${res.height})`,
      });
    } catch (err) {
      const osLabel = macosStatus.platform === 'win32' ? 'Windows' : 'Mac';
      setExportStatus({
        type: 'error',
        text: err instanceof Error ? err.message : `设置 ${osLabel} 静态壁纸失败`,
      });
    } finally {
      setIsApplyingMacStatic(false);
    }
  }, [
    isExportBusy,
    macosStatus.supported,
    macosStatus.platform,
    preset,
    activeTuning,
    hasColorOverride,
    activeFavorite,
    resolution,
    displayTarget,
    displayTitle,
  ]);

  // One-click apply live wallpaper on macOS (renders 1080p/4K seamless loop MP4 + sets fallback PNG + launches detached daemon)
  const handleApplyMacLive = useCallback(async () => {
    if (isExportBusy || !macosStatus.supported) return;
    setExportStatus(null);
    setDrawerOpen(false);
    setParamOpen(false);
    setImagePaletteOpen(false);
    setIsApplyingMacLive(true);
    setMacLiveStageText('准备无缝首帧兜底...');
    setRecordProgress({
      ratio: 0,
      elapsedSec: 0,
      totalSec: cycleInfo.cycleSec,
      renderedFrames: 0,
      totalFrames: cycleInfo.totalFrames,
      mimeType: 'video/mp4',
      phase: 'preparing',
    });

    const abort = new AbortController();
    macLiveAbortRef.current = abort;

    try {
      // Capture the first frame now, but bind it to the new live operation after it completes.
      // Uploading it as a static wallpaper here would replace the old live layer during a retry.
      let fallbackBlob: Blob | undefined;
      try {
        const fallbackPng = await capturePngFrame({
          acquireSource: (width, height) =>
            createExportSource(
              {
                preset,
                colors: activeTuning.colors,
                colorBack: activeTuning.colorBack,
                hasColorOverride,
                speed: cycleInfo.effectiveSpeed,
                customParams: activeTuning.params,
              },
              width,
              height
            ),
          time: preset.engine === 'lumen' || preset.engine === 'cosmos' ? 0 : 24,
          speed: cycleInfo.effectiveSpeed,
          engine: preset.engine,
          presetSlug: activeFavorite ? activeFavorite.title : `${preset.codeName}-${preset.label}`,
          resolution,
          download: false,
        });
        if (abort.signal.aborted) throw new Error('CANCELLED');
        fallbackBlob = fallbackPng.blob;
      } catch (fallbackErr) {
        if (
          abort.signal.aborted ||
          (fallbackErr instanceof Error &&
            (fallbackErr.message === 'CANCELLED' || fallbackErr.name === 'AbortError'))
        ) {
          throw new Error('CANCELLED');
        }
        // Fallback PNG is non-fatal; continue to live video generation
      }

      if (abort.signal.aborted) throw new Error('CANCELLED');
      setMacLiveStageText(null);

      const controller = startLoopVideoRecording({
        acquireSource: (width, height) =>
          createExportSource(
            {
              preset,
              colors: activeTuning.colors,
              colorBack: activeTuning.colorBack,
              hasColorOverride,
              speed: cycleInfo.effectiveSpeed,
              customParams: activeTuning.params,
            },
            width,
            height
          ),
        speed: activeTuning.speed,
        defaultSpeed: preset.defaultSpeed,
        isPlaying,
        engine: preset.engine,
        paperComponent: preset.engine === 'paper' ? preset.component : undefined,
        lumenBaseLoop,
        presetSlug: activeFavorite ? activeFavorite.title : `${preset.codeName}-${preset.label}`,
        resolution,
        download: false,
        onProgress: (p) => setRecordProgress(p),
      });
      recorderRef.current = controller;

      const result = await controller.promise;
      recorderRef.current = null;
      if (abort.signal.aborted) throw new Error('CANCELLED');

      setMacLiveStageText('正在启用 Mac 动态壁纸...');
      const nextStatus = await uploadMacLiveWallpaper(result.blob, {
        target: displayTarget,
        resolution,
        presetTitle: displayTitle,
        studioUrl: window.location.origin,
        fallbackBlob,
        onOperation: (operation) => { macOperationIdRef.current = operation.id; },
        signal: abort.signal,
      });
      setMacosStatus(nextStatus);
      setExportStatus({
        type: 'success',
        text: '已设为 Mac 动态壁纸，关闭网页仍继续运行',
      });
    } catch (err) {
      const isCancelled =
        (err instanceof Error && (err.message === 'CANCELLED' || err.name === 'AbortError'));
      await refreshMacosStatus();
      setExportStatus({
        type: 'error',
        text: isCancelled
          ? '已取消设置 Mac 动态壁纸。'
          : err instanceof Error
            ? err.message
            : '设置 Mac 动态壁纸失败',
      });
    } finally {
      recorderRef.current = null;
      macLiveAbortRef.current = null;
      macOperationIdRef.current = null;
      setIsApplyingMacLive(false);
      setMacLiveStageText(null);
      setRecordProgress(null);
    }
  }, [
    isExportBusy,
    macosStatus.supported,
    cycleInfo,
    preset,
    activeTuning,
    hasColorOverride,
    isPlaying,
    lumenBaseLoop,
    activeFavorite,
    resolution,
    displayTarget,
    displayTitle,
  ]);

  const handleCancelMacLive = useCallback(() => {
    macLiveAbortRef.current?.abort();
    recorderRef.current?.cancel();
  }, []);

  const handleMacControl = useCallback(
    async (action: 'pause' | 'resume' | 'stop') => {
      if (isControllingMac || !macosStatus.supported) return;
      setIsControllingMac(true);
      try {
        const nextStatus = await sendMacWallpaperControl(action, displayTarget);
        setMacosStatus(nextStatus);
        setExportStatus({
          type: 'success',
          text:
            action === 'pause'
              ? '已暂停 Mac 动态壁纸'
              : action === 'resume'
                ? '已恢复播放 Mac 动态壁纸'
                : '已停止动态壁纸，恢复静态桌面',
        });
      } catch (err) {
        setExportStatus({
          type: 'error',
          text: err instanceof Error ? err.message : '控制动态壁纸失败',
        });
      } finally {
        setIsControllingMac(false);
      }
    },
    [isControllingMac, macosStatus.supported, displayTarget]
  );

  const handleToggleLaunchAtLogin = useCallback(
    async (enabled: boolean) => {
      if (isTogglingLaunchAtLogin || !macosStatus.supported || !macosStatus.paired) return;
      setIsTogglingLaunchAtLogin(true);
      try {
        const nextStatus = await setMacLaunchAtLogin(enabled);
        setMacosStatus(nextStatus);
        setExportStatus({
          type: 'success',
          text: enabled ? '已开启开机自动启动并续播壁纸' : '已关闭开机自动启动',
        });
      } catch (err) {
        setExportStatus({
          type: 'error',
          text: err instanceof Error ? err.message : '更新开机自启设置失败',
        });
      } finally {
        setIsTogglingLaunchAtLogin(false);
      }
    },
    [isTogglingLaunchAtLogin, macosStatus.supported, macosStatus.paired]
  );

  const handlePairHelper = useCallback(async () => {
    if (isPairingHelper) return;
    setIsPairingHelper(true);
    setExportStatus(null);
    const controller = new AbortController();
    pairingAbortRef.current = controller;
    let pairingId: string | null = null;
    let approved = false;
    try {
      const pairing = await requestHelperPairing('FocusLab Studio', controller.signal);
      pairingId = pairing.pairingId;
      const expiresAt = Date.parse(pairing.expiresAt);
      setExportStatus({ type: 'success', text: '请在弹出的小助手窗口中点击“允许”…' });
      while (Date.now() < (Number.isFinite(expiresAt) ? expiresAt : Date.now() + 120_000)) {
        const result = await pollHelperPairingStatus(pairingId, controller.signal);
        if (result.status === 'approved') {
          approved = true;
          await refreshMacosStatus();
          setExportStatus({ type: 'success', text: '已配对本机小助手' });
          break;
        }
        if (result.status === 'denied') throw new Error('你已拒绝本机小助手配对。');
        if (result.status === 'expired') throw new Error('配对请求已过期，请重试。');
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => { window.clearTimeout(timer); reject(controller.signal.reason ?? new DOMException('Aborted', 'AbortError')); };
          const timer = window.setTimeout(() => { controller.signal.removeEventListener('abort', onAbort); resolve(); }, 2500);
          controller.signal.addEventListener('abort', onAbort, { once: true });
        });
      }
      if (!approved) throw new Error('配对请求已过期，请重试。');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError') && !controller.signal.aborted) {
        setExportStatus({ type: 'error', text: err instanceof Error ? err.message : '配对失败' });
      }
    } finally {
      if (pairingId && !approved) await cancelHelperPairing(pairingId).catch(() => undefined);
      pairingAbortRef.current = null;
      setIsPairingHelper(false);
    }
  }, [isPairingHelper, refreshMacosStatus]);

  const handleCancelPairHelper = useCallback(() => {
    pairingAbortRef.current?.abort();
  }, []);

  const handleOpenLumenNativeExport = useCallback(() => {
    setExportOpen(false);
    setDrawerOpen(false);
    setParamOpen(false);
    setLumenExportInteractive(true);
    setLumenNativeUI(true);
    setTimeout(() => {
      stageRef.current?.openLumenNativeExport('video');
    }, 60);
  }, []);

  const hasOverlayOpen =
    drawerOpen ||
    paramOpen ||
    imagePaletteOpen ||
    exportOpen ||
    helperGuideOpen ||
    shortcutOpen;

  const effectiveHudVisible =
    hudVisible ||
    hudFocused ||
    drawerOpen ||
    paramOpen ||
    imagePaletteOpen ||
    exportOpen ||
    isExportBusy ||
    lumenNativeUI;

  return (
    <main
      onFocusCapture={() => {
        setHudFocused(true);
        wakeHud();
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setHudFocused(false);
          wakeHud();
        }
      }}
      className="relative h-screen w-screen overflow-hidden bg-[#090E18] select-none"
    >
      {/* Full-bleed live WebGL wallpaper stage */}
      <WallpaperStage
        ref={stageRef}
        preset={preset}
        colors={activeTuning.colors}
        colorBack={activeTuning.colorBack}
        hasColorOverride={hasColorOverride}
        speed={activeTuning.speed}
        customParams={activeTuning.params}
        isPlaying={isPlaying && !isExportBusy}
        isPageVisible={isPageVisible}
        lumenNativeUI={lumenNativeUI}
        lumenExportInteractive={lumenExportInteractive}
      />

      {/* Top-left: 3-pill primary category switcher + hover dynamic engine tray + scoped counter */}
      <TopBar
        activeCategory={activeCategory}
        activeEngine={preset.engine}
        currentIndex={categoryPosition.index}
        totalItems={categoryPosition.total}
        favoritesCount={store.favorites.length}
        visible={effectiveHudVisible}
        hasOverlayOpen={hasOverlayOpen}
        lumenNativeUI={lumenNativeUI}
        onSelectDynamicCategory={handleSelectDynamicCategory}
        onSelectDynamicEngine={handleSelectDynamicEngine}
        onSelectStaticCategory={handleSelectStaticCategory}
        onSelectFavoritesCategory={handleSelectFavoritesCategory}
        onHoverActivity={wakeHud}
        onToggleLumenNativeUI={() => {
          setDrawerOpen(false);
          setParamOpen(false);
          setImagePaletteOpen(false);
          setLumenNativeUI((prev) => {
            const next = !prev;
            if (!next) setLumenExportInteractive(false);
            return next;
          });
        }}
      />

      <div data-testid="helper-controls" data-helper-controls className={`fixed top-5 right-5 z-40 flex flex-col items-end transition-all duration-300 ${effectiveHudVisible || helperGuideOpen ? 'translate-y-0 opacity-100' : '-translate-y-1.5 pointer-events-none opacity-0'}`}>
        <div className="flex items-center gap-2">
        {detectHelperPlatform() !== 'unknown' && (
          <div className="group relative">
            <button type="button" data-testid="helper-trigger" aria-label="桌面小助手" aria-expanded={helperGuideOpen} disabled={isExportBusy} onClick={() => { setHelperGuideOpen(true); setExportOpen(false); setDrawerOpen(false); setParamOpen(false); setImagePaletteOpen(false); }} className="studio-glass-interactive flex h-[36px] shrink-0 cursor-pointer items-center gap-2 rounded-full px-3 text-[13px] font-medium text-slate-200 hover:text-white disabled:opacity-40">
              <span className={`h-2 w-2 rounded-full ${helperVersionStale ? 'bg-orange-300' : helperConnected ? 'bg-emerald-400' : 'bg-amber-300'}`} />
              <Monitor aria-hidden="true" className="h-3.5 w-3.5 min-[1100px]:hidden" />
              <span data-testid="helper-trigger-label" className="hidden whitespace-nowrap min-[1100px]:inline">{helperVersionStale ? '可更新' : helperConnected ? '小助手在线' : '桌面小助手'}</span>
            </button>
            {!exportOpen && !helperGuideOpen && <div data-testid="helper-hover-card" className="studio-glass-popover pointer-events-none absolute right-0 top-[calc(100%+10px)] w-[272px] rounded-2xl p-3 text-[11px] text-slate-300 opacity-0 transition-opacity delay-[120ms] duration-150 group-hover:opacity-100">
              <div className="font-medium text-slate-100">FocusLab 桌面小助手</div>
              <div className={`mt-1 ${helperConnected && !helperVersionStale ? 'text-emerald-200' : 'text-amber-200'}`}>{helperConnected ? helperVersionStale ? `可更新至 v${HELPER_VERSION}` : `● v${macosStatus.version || '版本待确认'}` : '● 未连接'}</div>
              {helperConnected ? <div className="mt-1 text-slate-300">{helperPlatformName} · {macosStatus.displays.length} 个屏幕 · {helperStateName}</div> : <ul className="mt-1 space-y-0.5 text-slate-400"><li>Web + 轻量桌面助手，免装重客户端</li><li>1080p / 4K 一键设静/动态桌面</li><li>134 套动静态壁纸、调参取色与收藏</li></ul>}
              <div className="mt-2 text-slate-500">{helperConnected ? '点击查看版本信息与使用指引 →' : '点击查看使用指引与下载 →'}</div>
            </div>}
          </div>
        )}

      {/* Top-right: Minimal macOS wallpaper apply & 16:9 full-loop MP4/PNG export popover */}
      <ExportPopover
        isOpen={exportOpen}
        activeEngine={preset.engine}
        resolution={resolution}
        cycleInfo={cycleInfo}
        isRecording={isRecording}
        isCapturingPng={isCapturingPng}
        progress={recordProgress}
        statusMessage={exportStatus}
        macosStatus={macosStatus}
        activeTab={exportTab}
        displayTarget={displayTarget}
        isApplyingMacStatic={isApplyingMacStatic}
        isApplyingMacLive={isApplyingMacLive}
        macLiveStageText={macLiveStageText}
        isControllingMac={isControllingMac}
        isTogglingLaunchAtLogin={isTogglingLaunchAtLogin}
        isPairingHelper={isPairingHelper}
        onToggleOpen={() => {
          setExportOpen((v) => {
            const next = !v;
            if (next) {
              setHelperGuideOpen(false);
              setDrawerOpen(false);
              setParamOpen(false);
              setImagePaletteOpen(false);
            }
            return next;
          });
          wakeHud();
        }}
        onChangeTab={(tab) => {
          setExportTab(tab);
          setExportStatus(null);
        }}
        onChangeDisplayTarget={setDisplayTarget}
        onChangeResolution={handleChangeResolution}
        onStartRecord={() => void handleStartRecord()}
        onCancelRecord={handleCancelRecord}
        onCapturePng={() => void handleCapturePng()}
        onApplyMacStatic={() => void handleApplyMacStatic()}
        onApplyMacLive={() => void handleApplyMacLive()}
        onCancelMacLive={handleCancelMacLive}
        onMacControl={(action) => void handleMacControl(action)}
        onToggleLaunchAtLogin={(enabled) => void handleToggleLaunchAtLogin(enabled)}
        onPairHelper={() => void handlePairHelper()}
        onCancelPairHelper={handleCancelPairHelper}
        onWakeHelper={wakeHelper}
        onRefreshHelper={() => void refreshMacosStatus()}
        onOpenLumenNativeExport={handleOpenLumenNativeExport}
      />
        </div>
      </div>

      <HelperGuideModal
        key={helperGuideOpen ? 'guide-open' : 'guide-closed'}
        open={helperGuideOpen}
        platform={detectHelperPlatform() === 'win32' ? 'win32' : 'darwin'}
        status={macosStatus}
        onClose={() => setHelperGuideOpen(false)}
        onConnect={() => { setHelperGuideOpen(false); setExportOpen(true); void handlePairHelper(); }}
        onRefresh={() => void refreshMacosStatus()}
        onDownload={(platform) => { const url = getHelperDownloadUrl(platform); if (url) window.location.assign(url); }}
        onOpenSettings={() => { setHelperGuideOpen(false); setExportOpen(true); }}
      />

      {/* Real upstream open-source parameter inspector (320px frosted panel) */}
      <ParamInspector
        isOpen={paramOpen && !lumenNativeUI}
        preset={preset}
        params={activeTuning.params}
        isFavoriteMode={effectiveViewMode === 'favorites'}
        favoriteTitle={activeFavorite?.title}
        disabled={isExportBusy}
        onChangeParam={handleChangeParam}
        onResetParams={handleResetParamsOnly}
        onClose={() => {
          setParamOpen(false);
          wakeHud();
        }}
      />

      {/* Minimal frosted-glass quick-picker & favorites drawer */}
      <PresetDrawer
        isOpen={drawerOpen && !lumenNativeUI}
        initialCategory={drawerInitialCategory}
        activeViewMode={effectiveViewMode}
        activePresetId={preset.id}
        activeFavoriteId={activeFavorite?.id ?? null}
        presetStates={store.presetStates}
        favorites={store.favorites}
        onSelectPresetIndex={switchToPresetIndex}
        onSelectFavorite={switchToFavoriteId}
        onRenameFavorite={(id, title) =>
          setStore((prev) => renameFavoriteRecipe(prev, id, title))
        }
        onDuplicateFavorite={(id) =>
          setStore((prev) => duplicateFavoriteRecipe(prev, id).data)
        }
        onDeleteFavorite={(id) => setStore((prev) => deleteFavoriteRecipe(prev, id))}
        onExportFavorites={() => {
          const json = exportFavoritesJson(store.favorites);
          triggerDownload(
            new Blob([json], { type: 'application/json' }),
            'paper-shaders-favorites.json'
          );
        }}
        onImportFavorites={(rawJson) => {
          try {
            const { imported, merged } = importFavoritesJson(rawJson, store.favorites);
            setStore((prev) => ({ ...prev, favorites: merged }));
            return { count: imported.length };
          } catch (err) {
            return { count: 0, error: err instanceof Error ? err.message : '解析失败' };
          }
        }}
        onResetAllPresets={() => {
          setStore((prev) => resetAllPresetsTuning(prev));
          stageRef.current?.resetDefaults();
          setLumenNativeModified(false);
          showToast('已重置全部壁纸默认态（收藏已保留）');
        }}
        onClose={() => {
          setDrawerOpen(false);
          wakeHud();
        }}
      />

      {/* Image palette extractor popover */}
      <ImagePalettePopover
        isOpen={imagePaletteOpen && !lumenNativeUI}
        previewUrl={imageRef?.previewUrl ?? null}
        fileName={imageRef?.fileName ?? null}
        mode={imageRef?.mode ?? 'dark-studio'}
        candidates={imageRef?.candidates ?? []}
        activeColors={activeTuning.colors}
        colorCount={activeTuning.colorCount}
        maxColors={preset.colorCapability.max}
        isExtracting={isExtractingImage}
        errorText={imageExtractError}
        disabled={isExportBusy}
        onSelectFile={(file) => void handleProcessImageFile(file, 'upload')}
        onChangeMode={handleChangeImageMode}
        onNextVariant={handleNextImageVariant}
        onReapplyCurrentCount={handleReapplyImagePalette}
        onClearImage={handleClearImageRef}
        onClose={() => {
          setImagePaletteOpen(false);
          wakeHud();
        }}
      />

      {/* Global drag-and-drop translucent overlay */}
      {isDragOverImage && !isExportBusy && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-[#60A5FA]/75 bg-[#090E18]/65 backdrop-blur-md transition-opacity"
        >
          <div className="studio-glass flex flex-col items-center gap-2 rounded-2xl px-8 py-6 text-center">
            <ImagePlus className="h-8 w-8 text-[#60A5FA]" />
            <p className="text-[15px] font-semibold text-slate-100">
              松手提取图片关键配色
            </p>
            <p className="text-[12px] text-slate-400">
              100% 本地离线提取 · 立即应用到当前壁纸
            </p>
          </div>
        </div>
      )}

      {/* Bottom-center: Auto-hiding playback, color count & favorites dock */}
      <BottomDock
        preset={preset}
        displayTitle={displayTitle}
        isFavoriteMode={effectiveViewMode === 'favorites'}
        isFavorited={isCurrentFavorited}
        colors={activeTuning.colors}
        colorCount={activeTuning.colorCount}
        speed={activeTuning.speed}
        isPlaying={isPlaying}
        isFullscreen={isFullscreen}
        isDrawerOpen={drawerOpen}
        isParamOpen={paramOpen}
        isImagePaletteOpen={imagePaletteOpen}
        hasReferenceImage={Boolean(imageRef)}
        isModified={hasModifiedSettings}
        isRecording={isExportBusy}
        toastText={toastText}
        visible={effectiveHudVisible && !lumenNativeUI}
        onPrev={handlePrev}
        onNext={handleNext}
        onToggleDrawer={() => {
          setDrawerInitialCategory(activeCategory);
          setDrawerOpen((v) => {
            const next = !v;
            if (next) {
              setHelperGuideOpen(false);
              setExportOpen(false);
              setParamOpen(false);
              setImagePaletteOpen(false);
              setShortcutOpen(false);
            }
            return next;
          });
          wakeHud();
        }}
        onToggleParams={() => {
          setParamOpen((v) => {
            const next = !v;
            if (next) {
              setDrawerOpen(false);
              setExportOpen(false);
              setImagePaletteOpen(false);
            }
            return next;
          });
          wakeHud();
        }}
        onToggleImagePalette={() => {
          setImagePaletteOpen((v) => {
            const next = !v;
            if (next) {
              setDrawerOpen(false);
              setExportOpen(false);
              setParamOpen(false);
            }
            return next;
          });
          wakeHud();
        }}
        onSaveFavorite={handleToggleFavorite}
        onChangeColorCount={handleChangeColorCount}
        onChangeSingleColor={handleChangeSingleColor}
        onRandomizeColors={handleRandomizeColors}
        onChangeSpeed={handleChangeSpeed}
        onTogglePlay={() => {
          if (isExportBusy) return;
          setIsPlaying((v) => !v);
          wakeHud();
        }}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onResetDefaults={handleResetDefaults}
      />

      {/* Lower-left keyboard shortcut hint. It follows the HUD fade and keeps
          the longer help copy out of the bottom dock's layout budget. */}
      <div
        data-shortcut-fab
        data-testid="shortcut-fab"
        className={`fixed bottom-24 left-4 z-40 transition-all duration-300 ${
          effectiveHudVisible || shortcutOpen || (shortcutHover && !shortcutDismissed)
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-2 opacity-0'
        }`}
        onPointerEnter={() => {
          setShortcutHover(true);
          setShortcutDismissed(false);
          wakeHud();
        }}
        onPointerLeave={() => {
          setShortcutHover(false);
          setShortcutDismissed(false);
        }}
      >
        <button
          type="button"
          aria-label="查看快捷键"
          aria-expanded={shortcutOpen}
          onClick={() => {
            setShortcutDismissed(false);
            setShortcutOpen((open) => {
              const next = !open;
              if (next) {
                setHelperGuideOpen(false);
                setExportOpen(false);
                setDrawerOpen(false);
                setParamOpen(false);
                setImagePaletteOpen(false);
              }
              return next;
            });
            wakeHud();
          }}
          className="studio-glass-interactive flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-sm font-semibold text-slate-200 hover:text-white"
        >
          ?
        </button>
        <div
          role="tooltip"
          data-testid="shortcut-card"
          aria-hidden={!(shortcutOpen || (shortcutHover && !shortcutDismissed))}
          className={`studio-glass absolute bottom-[calc(100%+10px)] left-0 w-[206px] rounded-2xl p-3 text-[11px] text-slate-300 transition-all duration-150 ${
            shortcutOpen || (shortcutHover && !shortcutDismissed)
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-1 opacity-0'
          }`}
        >
          <div className="mb-2 text-xs font-medium text-slate-100">快捷键</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <span><kbd className="font-mono text-slate-100">←/→</kbd> 切换预设</span>
            <span><kbd className="font-mono text-slate-100">Space</kbd> 播放/暂停</span>
            <span><kbd className="font-mono text-slate-100">R</kbd> 随机配色</span>
            <span><kbd className="font-mono text-slate-100">P</kbd> 快选抽屉</span>
            <span><kbd className="font-mono text-slate-100">F</kbd> 全屏</span>
            <span><kbd className="font-mono text-slate-100">Esc</kbd> 关闭浮层</span>
          </div>
        </div>
      </div>
    </main>
  );
}
