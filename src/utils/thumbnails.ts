/**
 * Offline preset thumbnail URL helpers, CSS gradient fallback, and lightweight
 * client-side favorite recipe snapshot capture (320x180 WebP q0.72).
 */

export function getPresetThumbnailUrl(presetId: string): string {
  return `/thumbnails/${encodeURIComponent(presetId)}.webp`;
}

export function buildFallbackGradient(colorBack: string, colors: string[]): string {
  const bg = colorBack || '#090E18';
  const c0 = colors[0] || '#3B82F6';
  const c1 = colors[1] || '#1E3A8A';
  const c2 = colors[2] || c0;
  return `radial-gradient(circle at 24% 28%, ${c0}cc 0%, transparent 56%), radial-gradient(circle at 78% 72%, ${c1}bb 0%, transparent 60%), linear-gradient(135deg, ${bg} 0%, ${c2}66 100%)`;
}

/**
 * Captures a compact 320x180 16:9 WebP snapshot from a live WebGL canvas for a saved favorite.
 * Returns undefined silently on any taint, blank frame, or browser failure so saving a favorite
 * is never blocked.
 */
export function captureCanvasThumbnailDataUrl(
  sourceCanvas: HTMLCanvasElement | null | undefined,
  width = 320,
  height = 180
): string | undefined {
  if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) return undefined;
  try {
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d', { alpha: false });
    if (!ctx) return undefined;

    ctx.fillStyle = '#090e18';
    ctx.fillRect(0, 0, width, height);

    const scale = Math.max(width / sourceCanvas.width, height / sourceCanvas.height);
    const sw = width / scale;
    const sh = height / scale;
    const sx = (sourceCanvas.width - sw) / 2;
    const sy = (sourceCanvas.height - sh) / 2;
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, width, height);

    // Quick sanity check that frame isn't completely blank/black
    const probe = ctx.getImageData(0, 0, Math.min(32, width), Math.min(18, height)).data;
    let sum = 0;
    for (let i = 0; i < probe.length; i += 4) {
      sum += probe[i] + probe[i + 1] + probe[i + 2];
    }
    if (sum / (probe.length * 0.75) < 0.2) {
      return undefined;
    }

    let dataUrl = out.toDataURL('image/webp', 0.72);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = out.toDataURL('image/jpeg', 0.78);
    }
    // Guard against unusually huge data URLs bloating localStorage
    if (!dataUrl.startsWith('data:image/') || dataUrl.length > 65_000) {
      return undefined;
    }
    return dataUrl;
  } catch {
    return undefined;
  }
}
