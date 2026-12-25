import { Download, RefreshCw, X } from 'lucide-react';
import type { MacWallpaperStatus } from '../utils/macosWallpaper';

interface HelperGuideModalProps {
  open: boolean;
  platform: 'darwin' | 'win32';
  status: MacWallpaperStatus;
  expectedVersion?: string;
  onClose: () => void;
  onConnect: () => void;
  onRefresh: () => void;
  onDownload: () => void;
  onOpenSettings: () => void;
}

export function HelperGuideModal({ open, platform, status, expectedVersion = '1.0.0', onClose, onConnect, onRefresh, onDownload, onOpenSettings }: HelperGuideModalProps) {
  if (!open) return null;
  const online = status.availability === 'available' && status.paired;
  const stale = Boolean(status.version && status.version !== expectedVersion);
  const steps = platform === 'darwin'
    ? ['下载并打开 FocusLab 小助手', '回到网页点击“立即连接”', '在本机弹窗中点击“允许”']
    : ['下载并解压 FocusLab 小助手', '双击运行后回到网页', '在本机确认窗口点击“允许”'];
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#040812]/60 p-4 backdrop-blur-sm" role="presentation" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="桌面小助手使用指引" className="w-[min(520px,92vw)] rounded-3xl border border-white/10 bg-[#0b1220]/95 p-5 text-slate-100 shadow-2xl animate-[helperGuideIn_150ms_cubic-bezier(0.16,1,0.3,1)]">
        <header className="flex items-start justify-between gap-3">
          <div><h2 className="text-base font-semibold">桌面小助手</h2><p className="mt-1 text-xs text-slate-400">本机壁纸控制与多显示器播放</p></div>
          <button type="button" aria-label="关闭使用指引" onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {['本地运行', '逐屏控制', '离线配对'].map((label) => <div key={label} className="rounded-xl border border-white/10 bg-white/[0.035] px-2 py-2 text-center text-[11px] text-slate-300">{label}</div>)}
        </div>
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex items-center justify-between text-xs"><span className={online ? 'text-emerald-200' : 'text-amber-200'}>{online ? '● 小助手在线' : stale ? '● 需要更新' : '● 尚未连接'}</span><span className="text-slate-500">{status.platform || platform}</span></div>
          {online ? <p className="mt-2 text-[11px] text-slate-400">版本 {status.version || '未知'}{stale ? `（最新 ${expectedVersion}）` : ''} · {status.displays.length} 个屏幕 · 当前状态 {status.state || 'idle'}</p> : <ol className="mt-2 space-y-1.5 text-[11px] text-slate-300">{steps.map((step, i) => <li key={step}><span className="mr-2 text-slate-500">{i + 1}</span>{step}</li>)}</ol>}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {!online && <button type="button" onClick={onDownload} className="flex-1 rounded-full bg-[#4F8FFF] px-3 py-2 text-xs font-semibold"><Download className="mr-1 inline h-3.5 w-3.5" />下载小助手</button>}
          <button type="button" onClick={online ? onOpenSettings : onConnect} className="flex-1 rounded-full border border-white/15 bg-white/[0.05] px-3 py-2 text-xs font-medium">{online ? '去设置壁纸' : '我已安装 · 立即连接'}</button>
          <button type="button" onClick={onRefresh} className="rounded-full border border-white/10 p-2 text-slate-300" aria-label="重新检测"><RefreshCw className="h-3.5 w-3.5" /></button>
        </div>
      </section>
    </div>
  );
}
