/** Buttons/dialogs retain their native keyboard behavior; only the canvas owns shortcuts. */
export function isolatesCanvasShortcuts(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('input,textarea,select,button,a,[contenteditable="true"],[role="dialog"]'));
}
