import { createHash } from 'node:crypto';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { escapeHtml } from '../embed/view-page.js';

export type DoneKind = 'done' | 'cancelled' | 'failed';

export const DONE_STATUS: Record<DoneKind, number> = { done: 200, cancelled: 200, failed: 400 };

const SCRIPT = 'window.close();';
const STYLE =
  'body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#f6f5f1;color:#1f1f1f}' +
  'main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .75rem}p{margin:0 0 1.5rem}' +
  'a{color:#1f5f4a;font-weight:600}';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('base64');

const DONE_CSP =
  `default-src 'none'; script-src 'sha256-${sha256(SCRIPT)}'; style-src 'sha256-${sha256(STYLE)}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

export const DONE_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': DONE_CSP,
};

/** The small page that closes the OAuth tab; the link to `/` stays for browsers that refuse to close it. */
export function renderDonePage(kind: DoneKind): string {
  const texts = cloudTexts().connections;
  const title = { done: texts.doneTitle, cancelled: texts.cancelledTitle, failed: texts.failedTitle }[kind];
  const body = { done: texts.doneText, cancelled: texts.cancelledText, failed: texts.failedText }[kind];
  return (
    `<!doctype html><html lang="${uiLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main>` +
    `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p>` +
    `<a href="/">${escapeHtml(texts.backToOak)}</a>` +
    `</main><script>${SCRIPT}</script></body></html>`
  );
}
