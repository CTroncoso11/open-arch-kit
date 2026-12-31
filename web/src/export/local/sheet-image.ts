import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { flattenPrintGrey } from './print-grey';
import { CLS } from '../../components/canvas/svg-names';

interface SheetImage {
  image: HTMLImageElement;
  width: number;
  height: number;
}

interface GroupingRule extends CSSRule {
  readonly cssRules: CSSRuleList;
}

function isStyleRule(rule: CSSRule): rule is CSSStyleRule {
  return 'selectorText' in rule && typeof rule.selectorText === 'string';
}

function isGroupingRule(rule: CSSRule): rule is GroupingRule {
  return 'cssRules' in rule;
}

function splitSelectorList(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      parts.push(selector.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(selector.slice(start));
  return parts;
}

function scopeSvgSelector(selector: string): string {
  return splitSelectorList(selector)
    .map((part) => {
      const trimmed = part.trim();
      return /^svg(?![-\w])/.test(trimmed) ? `:where(body) ${trimmed}` : trimmed;
    })
    .join(', ');
}

function scopeRules(rules: CSSRuleList): boolean {
  let changed = false;
  for (const rule of Array.from(rules)) {
    if (isStyleRule(rule)) {
      const next = scopeSvgSelector(rule.selectorText);
      if (next !== rule.selectorText) {
        rule.selectorText = next;
        changed = true;
      }
    } else if (isGroupingRule(rule) && scopeRules(rule.cssRules)) {
      changed = true;
    }
  }
  return changed;
}

/** Prefixes selectors starting with `svg` with `:where(body)`, so the image wrapper does not match them. */
function scopeSvgCss(css: string): string {
  if (!/\bsvg\b/.test(css)) return css;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  if (!scopeRules(sheet.cssRules)) return css;
  return Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n');
}

/** Rewrites the style blocks of a sheet document for its SVG image wrapper. */
export function scopeSvgStyles(doc: Document): void {
  for (const style of Array.from(doc.querySelectorAll('style'))) {
    const css = style.textContent ?? '';
    const scoped = scopeSvgCss(css);
    if (scoped !== css) style.textContent = scoped;
  }
}

/** The Google Fonts links of the sheet document, which an exported image cannot load. */
const GOOGLE_FONT_LINKS = /<link[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g;

/** Removes the Google Fonts links and injects `css` (the embedded Lato faces) at the start of the head. */
export function cleanSheetHtml(html: string, css?: string): string {
  const without = html.replace(GOOGLE_FONT_LINKS, '');
  return css ? without.replace('<head>', `<head><style>${css}</style>`) : without;
}

/** The sheet document as an SVG image, with the whole document preserved (keeps the body class). */
export function svgDataUrl(documentXml: string, width: number, height: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="${width}" height="${height}">${documentXml}</foreignObject></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface SheetFrame {
  doc: Document;
  remove(): void;
}

/** A hidden, 1600 px wide iframe that lays out `html`, removed by the caller. */
export function createSheetFrame(html: string): SheetFrame {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1600px;border:0;visibility:hidden;';
  document.body.append(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error(panelTexts().export.sheetNoDocument);
  }
  doc.open();
  doc.write(html);
  doc.close();
  return { doc, remove: () => frame.remove() };
}

/** Loads a data: URL into an image, ready to be painted. */
export async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/**
 * Lays out the sheet in a hidden iframe, waits for the fonts, measures .oak-sheet and returns it as an SVG image,
 * with the width and height rounded up. The iframe is always removed.
 */
export async function sheetImage(html: string, css?: string): Promise<SheetImage> {
  const cleaned = cleanSheetHtml(html, css);
  const frame = createSheetFrame(cleaned);
  try {
    await frame.doc.fonts?.ready;
    const sheet = frame.doc.querySelector(`.${CLS.sheet}`);
    if (!sheet) throw new Error(panelTexts().export.sheetMissing);
    const box = sheet.getBoundingClientRect();
    const width = Math.ceil(box.width);
    const height = Math.ceil(box.height);
    flattenPrintGrey(frame.doc);
    scopeSvgStyles(frame.doc);
    const documentXml = new XMLSerializer().serializeToString(frame.doc.documentElement);
    const image = await loadImage(svgDataUrl(documentXml, width, height));
    return { image, width, height };
  } finally {
    frame.remove();
  }
}
