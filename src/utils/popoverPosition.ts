export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SizeLike {
  width: number;
  height: number;
}

export type PreviewPlacement = 'right' | 'left' | 'top' | 'bottom';

export interface PopoverPositionResult {
  left: number;
  top: number;
  placement: PreviewPlacement;
}

function clamp(v: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes a viewport-safe position for the hover large-preview popover.
 *
 * Strategy:
 * 1. On wide screens where `containerRect` (drawer) leaves full room on its right edge,
 *    place cleanly outside the drawer's right edge so zero drawer cards are obscured.
 * 2. Otherwise try to the right of `anchorRect` (hovered card).
 * 3. If right doesn't fit, flip to the left of `anchorRect`.
 * 4. If neither side fits (narrow screens), place above `anchorRect`, else below.
 * 5. Always clamp strictly within `[margin, viewport - size - margin]` so nothing clips.
 */
export function computePreviewPopoverPosition(
  anchorRect: RectLike,
  popoverSize: SizeLike,
  viewport: SizeLike,
  margin = 12,
  containerRect?: RectLike | null,
  gap = 12
): PopoverPositionResult {
  const maxLeft = Math.max(margin, viewport.width - popoverSize.width - margin);
  const maxTop = Math.max(margin, viewport.height - popoverSize.height - margin);
  const centeredTop = clamp(
    anchorRect.top + anchorRect.height / 2 - popoverSize.height / 2,
    margin,
    maxTop
  );
  const centeredLeft = clamp(
    anchorRect.left + anchorRect.width / 2 - popoverSize.width / 2,
    margin,
    maxLeft
  );

  // 1. Prefer outside drawer's right edge when viewport is wide enough (e.g. 1600px/1920px)
  if (containerRect) {
    const outsideRight = containerRect.right + gap;
    if (outsideRight + popoverSize.width <= viewport.width - margin) {
      return {
        left: Math.round(clamp(outsideRight, margin, maxLeft)),
        top: Math.round(centeredTop),
        placement: 'right',
      };
    }
  }

  // 2. Right of hovered card
  const rightX = anchorRect.right + gap;
  if (rightX + popoverSize.width <= viewport.width - margin) {
    return {
      left: Math.round(clamp(rightX, margin, maxLeft)),
      top: Math.round(centeredTop),
      placement: 'right',
    };
  }

  // 3. Left of hovered card
  const leftX = anchorRect.left - gap - popoverSize.width;
  if (leftX >= margin) {
    return {
      left: Math.round(clamp(leftX, margin, maxLeft)),
      top: Math.round(centeredTop),
      placement: 'left',
    };
  }

  // 4. Above hovered card
  const topY = anchorRect.top - gap - popoverSize.height;
  if (topY >= margin) {
    return {
      left: Math.round(centeredLeft),
      top: Math.round(clamp(topY, margin, maxTop)),
      placement: 'top',
    };
  }

  // 5. Below hovered card (clamped to viewport)
  const bottomY = anchorRect.bottom + gap;
  return {
    left: Math.round(centeredLeft),
    top: Math.round(clamp(bottomY, margin, maxTop)),
    placement: 'bottom',
  };
}
