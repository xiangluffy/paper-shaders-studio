/** Buttons/dialogs retain their native keyboard behavior; only the canvas owns shortcuts. */
export function isolatesCanvasShortcuts(target: EventTarget | null, key?: string): boolean {
  if (!(target instanceof Element)) return false;
  // Arrow navigation remains global when a normal toolbar button/link has focus.
  // Text editing, range/select controls, and any open dialog retain native focus.
  if (target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]')) return true;
  if (key === 'ArrowLeft' || key === 'ArrowRight') return false;
  return Boolean(target.closest('button,a,[role="button"],[role="slider"]'));
}
