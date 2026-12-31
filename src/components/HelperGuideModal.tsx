import { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { HELPER_PROTOCOL, HELPER_VERSION } from '../helperProtocol';
import type { MacWallpaperStatus } from '../utils/macosWallpaper';

type HelperPlatform = 'darwin' | 'win32';

interface HelperGuideModalProps {
  open: boolean;
  platform: HelperPlatform;
  status: MacWallpaperStatus;
  expectedVersion?: string;
  onClose: () => void;
  onConnect: () => void;
  onRefresh: () => void;
  onDownload: (platform: HelperPlatform) => void;
  onOpenSettings: () => void;
}

/** Compare numeric release versions; a newer installed helper is never an update. */
function needsUpdate(current: string | undefined, expected: string): boolean {
  const parse = (version: string) => /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  const lhs = current && parse(current);
  const rhs = parse(expected);
  if (!lhs || !rhs) return false;
  for (let i = 1; i <= 3; i += 1) {
    if (Number(lhs[i]) !== Number(rhs[i])) return Number(lhs[i]) < Number(rhs[i]);
  }
  return current!.includes('-') && !expected.includes('-');
}

const CAPABILITIES = [
  ['Web + 轻应用', '网页创作调色，轻量助手接管桌面，免装重客户端'],
  ['1080p / 4K 静动态上桌', '无感循环直铺桌面图标后，支持多屏控制'],
  ['高度自定义壁纸', '134 套动静态壁纸，传图取色、调参收藏随心定制'],
] as const;

function UsageGuide({ platform }: { platform: HelperPlatform }) {
  const mac = platform === 'darwin';
  return (
    <ol className="space-y-2.5 text-[12px] leading-relaxed text-slate-300">
      <li className="flex gap-2.5"><span className="text-slate-500">1</span><span>{mac ? '下载解压，将小助手拖入「应用程序」打开' : '下载解压后，直接双击 FocusLabHelper.exe 运行'}</span></li>
      <li className="flex gap-2.5"><span className="text-slate-500">2</span><span>{mac ? '首次如被拦截，到「系统设置 → 隐私与安全性 → 仍要打开」放行' : '首次如弹 SmartScreen，点「更多信息 → 仍要运行」放行'}</span></li>
      <li className="flex gap-2.5"><span className="text-slate-500">3</span><span>{mac ? '菜单栏亮图标后，点击本机弹窗「允许」即可直连' : '托盘亮图标后，点击本机弹窗「允许」即可直连'}</span></li>
    </ol>
  );
}

export function HelperGuideModal({ open, platform, status, expectedVersion = HELPER_VERSION, onClose, onConnect, onRefresh, onDownload, onOpenSettings }: HelperGuideModalProps) {
  const [selectedPlatform, setSelectedPlatform] = useState<HelperPlatform>(platform);
  useEffect(() => { if (open) setSelectedPlatform(platform); }, [open, platform]);
  if (!open) return null;
  const online = status.availability === 'available' && status.paired === true;
  const updateAvailable = needsUpdate(status.version, expectedVersion);
  const protocol = (status as MacWallpaperStatus & { protocol?: string }).protocol || HELPER_PROTOCOL;
  const system = status.platform === 'darwin' ? 'macOS' : status.platform === 'win32' ? 'Windows' : '未知';
  const downloadLabel = online && updateAvailable ? '下载新版本' : selectedPlatform === 'darwin' ? '下载 macOS 小助手' : '下载 Windows 小助手 (.zip)';
  const badge = online ? updateAvailable ? `发现新版本 v${expectedVersion}` : status.version ? `● v${status.version} 已是最新` : '● 版本待确认' : '未连接';
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#040812]/60 p-4 backdrop-blur-sm" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="FocusLab 桌面小助手使用指引" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }} className="studio-glass-popover w-[min(520px,92vw)] max-h-[90vh] overflow-y-auto rounded-3xl p-5 text-slate-100 animate-[helperGuideIn_150ms_cubic-bezier(0.16,1,0.3,1)]">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold">FocusLab 桌面小助手</h2><span data-testid="guide-status-badge" className={`rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] ${online && !updateAvailable ? 'text-emerald-200' : 'text-amber-200'}`}>{badge}</span></div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">Web 创作 + 轻量桌面伴侣，网页一键自定义并应用桌面壁纸</p>
          </div>
          <button type="button" aria-label="关闭使用指引" onClick={onClose} className="shrink-0 rounded-full p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/65"><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-4 grid grid-cols-3 gap-2">{CAPABILITIES.map(([title, description]) => <div key={title} data-testid="guide-capability" className="rounded-xl bg-white/[0.045] px-2 py-3 text-center"><h3 className="text-xs font-medium text-slate-200">{title}</h3><p className="mt-1 text-[10px] leading-relaxed text-slate-500">{description}</p></div>)}</div>
        {online && <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl bg-white/[0.04] p-3 text-[11px]">{[['当前版本', status.version || '未知'], ['最新版本', expectedVersion], ['协议版本', protocol || '未知'], ['系统', system], ['屏幕数量', `${status.displays.length} 个`]].map(([label, value]) => <div key={label} className="flex justify-between gap-2"><span className="text-slate-500">{label}</span><span className="text-slate-300">{value}</span></div>)}</div>}
        <div className="mt-3 rounded-2xl bg-white/[0.04] p-3">
          {online ? <details><summary className="cursor-pointer list-none text-xs font-medium text-slate-300">查看使用指引 ⌄</summary><div className="mt-3"><UsageGuide platform={selectedPlatform} /></div></details> : <><h3 className="text-xs font-medium text-slate-200">使用指引</h3><div className="my-3 grid grid-cols-2 gap-1 rounded-full bg-black/25 p-1" role="tablist" aria-label="小助手系统">{(['darwin', 'win32'] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={selectedPlatform === item} onClick={() => setSelectedPlatform(item)} className={`rounded-full py-1 text-xs transition ${selectedPlatform === item ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-slate-200'}`}>{item === 'darwin' ? 'macOS 使用指引' : 'Windows 使用指引'}</button>)}</div><UsageGuide platform={selectedPlatform} /></>}
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-slate-500">{selectedPlatform === 'darwin' ? 'macOS ZIP 约 0.4 MB，本测试包未公证' : 'Windows ZIP 约 0.5 MB，本测试包未签名'}，请仅在确认下载来源后{selectedPlatform === 'darwin' ? '放行' : '运行'}。配对仅需在本机确认。</p>
        <div data-testid="guide-actions" className="mt-4 flex flex-nowrap items-center gap-2">
          <button type="button" onClick={online ? onOpenSettings : () => onDownload(selectedPlatform)} title={online ? '去设置壁纸' : downloadLabel} className="flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#4F8FFF] px-2 text-[11px] font-semibold transition hover:bg-[#3B82F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70">{!online && <Download className="h-3.5 w-3.5 shrink-0" />}<span className="truncate">{online ? '去设置壁纸' : downloadLabel}</span></button>
          <button type="button" onClick={online ? () => onDownload(selectedPlatform) : onConnect} className="h-9 min-w-0 flex-1 truncate whitespace-nowrap rounded-full bg-white/[0.07] px-2 text-[11px] font-medium transition hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70">{online ? downloadLabel : '我已安装 · 立即连接'}</button>
          <button type="button" onClick={onRefresh} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 transition hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]/70" aria-label="重新检测" title="重新检测"><RefreshCw className="h-3.5 w-3.5" /></button>
        </div>
      </section>
    </div>
  );
}
