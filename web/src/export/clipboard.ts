import { panelTexts } from 'oak-format/engine/i18n/panel.js';
/** The async Clipboard API exists only in secure contexts (HTTPS, localhost); the LAN panel runs on plain HTTP. */
const asyncClipboard = (): Clipboard | undefined => (window.isSecureContext && typeof navigator.clipboard !== 'undefined' ? navigator.clipboard : undefined);

/** Copies whatever `node` holds through the legacy copy command; works on plain HTTP inside a user gesture. */
function copyNode(node: HTMLElement): boolean {
  node.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  // Behind a modal dialog the page is inert, and an inert field cannot be selected.
  ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(node);
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(node);
  selection?.removeAllRanges();
  selection?.addRange(range);
  if (node instanceof HTMLTextAreaElement) node.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    selection?.removeAllRanges();
    node.remove();
  }
}

export async function copyText(text: string): Promise<void> {
  const clipboard = asyncClipboard();
  if (clipboard) return clipboard.writeText(text);
  const area = document.createElement('textarea');
  area.value = text;
  if (!copyNode(area)) throw new Error(panelTexts().clipboard.noText);
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? ok(reader.result) : fail(new Error(panelTexts().clipboard.badRead)));
    reader.onerror = () => fail(reader.error ?? new Error(panelTexts().clipboard.badRead));
    reader.readAsDataURL(blob);
  });
}

/**
 * Copies a PNG: as an image with the Clipboard API, else (plain HTTP) as HTML holding the image, which documents,
 * chats and slides paste as a picture. Throws when neither works.
 */
export async function copyPng(png: Promise<Blob>): Promise<'image' | 'html'> {
  const clipboard = asyncClipboard();
  if (clipboard && typeof ClipboardItem !== 'undefined') {
    await clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return 'image';
  }
  const holder = document.createElement('div');
  holder.contentEditable = 'true';
  const img = document.createElement('img');
  img.src = await dataUrl(await png);
  holder.append(img);
  if (!copyNode(holder)) throw new Error(panelTexts().clipboard.noImage);
  return 'html';
}

/**
 * Copies a text that is still on its way. The browser is asked inside the click, before the text is here: some refuse a
 * copy that comes after a wait. Rejects with the reason of `text` when that is what failed.
 */
export async function copyTextLater(text: Promise<string>): Promise<void> {
  const clipboard = asyncClipboard();
  if (clipboard && typeof ClipboardItem !== 'undefined') {
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
    // The browser may drop the promise without reading it; the caller still gets the reason through `text`.
    blob.catch(() => undefined);
    try {
      await clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      await text;
      return;
    } catch {
      // The text may be here now even if the browser refused to wait for it.
    }
  }
  await copyText(await text);
}
