/** The page of the build that shows a diagram to read. */
export const VIEW_FILE = 'view.html';
const VIEW_MARKER = '<!--oak:meta-->';

export const VIEW_HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex',
  'x-content-type-options': 'nosniff',
  /** No frame-ancestors: another site may show this page inside its own. */
  'content-security-policy':
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' data: blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'",
} as const;

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** One fixed picture for every diagram: without it a chat shows an empty box, and the server draws and keeps no pictures. */
const CARD_FILE = 'share-card.png';
const CARD_SIDE = 512;

interface ViewMeta {
  title: string;
  description: string;
  origin: string;
}

/** The view page with its meta tags, all HTML-escaped. */
export function renderViewPage(template: string, { title, description, origin }: ViewMeta): string {
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const meta = [
    `<title>${safeTitle}</title>`,
    `<meta property="og:title" content="${safeTitle}">`,
    `<meta property="og:site_name" content="Oak">`,
    `<meta property="og:type" content="website">`,
    `<meta name="description" content="${safeDescription}">`,
    `<meta property="og:description" content="${safeDescription}">`,
    `<meta property="og:image" content="${escapeHtml(`${origin}/${CARD_FILE}`)}">`,
    `<meta property="og:image:width" content="${CARD_SIDE}">`,
    `<meta property="og:image:height" content="${CARD_SIDE}">`,
    `<meta property="og:image:alt" content="Oak">`,
    `<meta name="twitter:card" content="summary">`,
  ].join('\n');
  return template.replace(VIEW_MARKER, () => meta);
}
