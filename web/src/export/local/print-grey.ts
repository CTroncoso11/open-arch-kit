const COLOUR_PROPERTIES = [
  'color', 'fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'background-color',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'text-decoration-color',
] as const;

const NO_FILTER = '.oak-theme-print svg, svg.oak-theme-print { filter: none !important; }';

/** The grey that `filter: grayscale(1)` gives to a computed colour; undefined when it is grey already or not a plain colour. */
export function greyOf(colour: string): string | undefined {
  const match = /^(?:rgba?|color\(srgb)[( ]\s*([^)]+)\)$/.exec(colour);
  if (!match?.[1]) return undefined;
  const unit = colour.startsWith('color') ? 255 : 1;
  const [r, g, b, alpha = 1] = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (r === undefined || g === undefined || b === undefined || [r, g, b, alpha].some(Number.isNaN)) return undefined;
  if (r === g && g === b) return undefined;
  const level = Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) * unit);
  return alpha === 1 ? `rgb(${level}, ${level}, ${level})` : `rgba(${level}, ${level}, ${level}, ${alpha})`;
}

/**
 * Writes the greys of the print theme into the drawing and removes its filter: Safari draws a filtered
 * element at 1x and enlarges it, which blurs the exported image and the printed page.
 */
export function flattenPrintGrey(doc: Document): void {
  const view = doc.defaultView;
  if (!view || !doc.querySelector('.oak-theme-print')) return;
  const changes: Array<() => void> = [];
  for (const element of Array.from(doc.querySelectorAll<HTMLElement | SVGElement>('.oak-theme-print svg, .oak-theme-print svg *, svg.oak-theme-print, svg.oak-theme-print *'))) {
    if (element.localName === 'image' || element.localName === 'img') {
      changes.push(() => element.style.setProperty('filter', 'grayscale(1)', 'important'));
      continue;
    }
    const computed = view.getComputedStyle(element);
    for (const property of COLOUR_PROPERTIES) {
      const grey = greyOf(computed.getPropertyValue(property));
      if (grey) changes.push(() => element.style.setProperty(property, grey, 'important'));
    }
  }
  for (const change of changes) change();
  const style = doc.createElement('style');
  style.textContent = NO_FILTER;
  doc.head.append(style);
}
