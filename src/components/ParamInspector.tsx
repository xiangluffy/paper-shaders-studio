import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { getParamSchemaForPreset } from '../data/paramSchemas';
import type { WallpaperPreset } from '../data/presets';

interface ParamInspectorProps {
  isOpen: boolean;
  preset: WallpaperPreset;
  params: Record<string, unknown>;
  isFavoriteMode: boolean;
  favoriteTitle?: string;
  disabled: boolean;
  onChangeParam: (key: string, value: number | string | boolean) => void;
  onResetParams: () => void;
  onClose: () => void;
}

export function ParamInspector({
  isOpen,
  preset,
  params,
  isFavoriteMode,
  favoriteTitle,
  disabled,
  onChangeParam,
  onResetParams,
  onClose,
}: ParamInspectorProps) {
  if (!isOpen) return null;

  const schema = getParamSchemaForPreset(preset);

  return (
    <aside
      role="dialog"
      aria-label="开源参数调试面板"
      className="studio-glass-drawer animate-[helperGuideIn_150ms_cubic-bezier(0.16,1,0.3,1)] fixed right-5 bottom-[104px] z-40 flex max-h-[58vh] w-[min(320px,92vw)] flex-col overflow-hidden rounded-2xl text-slate-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
            <h3 className="truncate text-[13px] font-semibold text-slate-100">
              {preset.codeName} 开源参数
            </h3>
          </div>
          <p className="mt-0.5 truncate text-[10.5px] text-slate-400">
            {isFavoriteMode
              ? `★ 独立保存至收藏：${favoriteTitle || preset.label}`
              : '改动自动记忆，不污染收藏配方'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onResetParams}
            title="重置此壁纸的开源参数为默认"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭参数面板"
            title="关闭参数面板 (Esc)"
            data-testid="param-inspector-close"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/60"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable controls */}
      <div className="studio-scrollbar flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {schema.map((field) => {
          const val = params[field.key];

          if (field.kind === 'select' && field.options) {
            const currentVal = String(val ?? field.options[0]?.value ?? '');
            return (
              <div key={field.key} className="space-y-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <label htmlFor={`param-${field.key}`} className="text-slate-300">
                    {field.label}
                  </label>
                  <span className="font-mono-num text-[10.5px] text-slate-500">
                    {field.key}
                  </span>
                </div>
                <select
                  id={`param-${field.key}`}
                  disabled={disabled}
                  value={currentVal}
                  onChange={(e) => onChangeParam(field.key, e.target.value)}
                  className="w-full cursor-pointer rounded-lg border border-white/10 bg-[#0F172A]/90 px-2.5 py-1.5 text-[12px] text-slate-100 outline-none transition focus:border-[#3B82F6]/65 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {field.options.map((opt) => (
                    <option key={String(opt.value)} value={String(opt.value)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          }

          if (field.kind === 'boolean') {
            const checked = Boolean(val);
            return (
              <div key={field.key} className="flex items-center justify-between py-0.5">
                <div>
                  <span className="text-[12px] text-slate-200">{field.label}</span>
                  <span className="font-mono-num ml-1.5 text-[10.5px] text-slate-500">
                    {field.key}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  aria-label={field.label}
                  disabled={disabled}
                  onClick={() => onChangeParam(field.key, !checked)}
                  className={`relative h-5 w-9 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    checked ? 'bg-[#3B82F6]' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                      checked ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            );
          }

          // Range slider
          const min = field.min ?? 0;
          const max = field.max ?? 1;
          const step = field.step ?? 0.01;
          const numVal = typeof val === 'number' && Number.isFinite(val) ? val : min;
          const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;

          return (
            <div key={field.key} className="space-y-1">
              <div className="flex items-center justify-between text-[11.5px]">
                <label htmlFor={`param-${field.key}`} className="text-slate-300">
                  {field.label}
                  <span className="font-mono-num ml-1.5 text-[10px] text-slate-500">
                    {field.key}
                  </span>
                </label>
                <span className="font-mono-num text-[11.5px] text-slate-200">
                  {numVal.toFixed(decimals)}
                </span>
              </div>
              <input
                id={`param-${field.key}`}
                type="range"
                min={min}
                max={max}
                step={step}
                value={Math.max(min, Math.min(max, numVal))}
                disabled={disabled}
                onChange={(e) => onChangeParam(field.key, parseFloat(e.target.value))}
                className="studio-slider w-full disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>
          );
        })}
      </div>
    </aside>
  );
}
