const EXCLUDED = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-code-editor], .cm-editor, dialog, [role="dialog"], [role="menu"]';

const isElementNode = (t: EventTarget | null): t is Element => t !== null && 'nodeType' in t && t.nodeType === 1;

/** True while the user types in a field, the code editor or a dialog: canvas shortcuts and clipboard stay out of the way. */
export function isTyping(target: EventTarget | null): boolean {
  const el = isElementNode(target) ? target : document.activeElement;
  return !!el?.closest(EXCLUDED);
}
