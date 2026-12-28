/* A strict reader of the XML that the drawings are, for the tests: a browser forgives what this one refuses. */

const TAG = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/y;
const ATTRIBUTE = /\s([\w:.-]+)="([^"]*)"/g;
const ENTITY = /&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g;
const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
/** What XML 1.0 has no way to write, half letters included. */
const NOT_XML = /[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

export interface Markup {
  /** Why it is not good XML, with the text around it; undefined when it is. */
  problem?: string;
  /** Each different element with the names of its attributes: a hostile text cannot add one. */
  elements: Set<string>;
  /** Every value of an attribute, by `element@name`. */
  attributes: Map<string, Set<string>>;
  /** The texts that are seen, one for each element that has one. */
  texts: string[];
  /** All the CSS. */
  css: string;
}

const plain = (text: string): string => text.replace(ENTITY, (entity) => ENTITIES[entity] ?? String.fromCodePoint(Number(entity.replace(/^&#/, entity.startsWith('&#x') ? '0' : '').replace(';', ''))));

export function readMarkup(markup: string): Markup {
  const out: Markup = { elements: new Set(), attributes: new Map(), texts: [], css: '' };
  const wrong = (why: string, at: number): Markup => ({ ...out, problem: `${why}: ${JSON.stringify(markup.slice(Math.max(0, at - 60), at + 90))}` });
  const odd = NOT_XML.exec(markup);
  if (odd) return wrong('a character that XML cannot hold', odd.index);
  const open: string[] = [];
  let at = 0;
  while (at < markup.length) {
    if (markup[at] !== '<') {
      const next = markup.indexOf('<', at);
      const end = next < 0 ? markup.length : next;
      const text = markup.slice(at, end);
      if (text.replace(ENTITY, '').includes('&')) return wrong('a bare &', at);
      if (open.at(-1) === 'style') out.css += plain(text);
      else if (text.trim() !== '') out.texts.push(plain(text));
      at = end;
      continue;
    }
    TAG.lastIndex = at;
    const tag = TAG.exec(markup);
    if (!tag) return wrong('not a tag', at);
    const [whole, close, name = '', attributes = '', alone] = tag;
    if (close) {
      if (open.pop() !== name) return wrong(`</${name}> closes nothing`, at);
    } else {
      const names: string[] = [];
      for (const [, key = '', value = ''] of attributes.matchAll(ATTRIBUTE)) {
        if (value.replace(ENTITY, '').includes('&')) return wrong('a bare & in an attribute', at);
        names.push(key);
        const place = `${name}@${key}`;
        out.attributes.set(place, (out.attributes.get(place) ?? new Set()).add(plain(value)));
      }
      if (new Set(names).size !== names.length) return wrong('a repeated attribute', at);
      out.elements.add(`${name} ${names.sort().join(' ')}`.trim());
      if (!alone) open.push(name);
    }
    at += whole.length;
  }
  return open.length > 0 ? wrong(`<${open.at(-1)}> is not closed`, markup.length) : out;
}

/** Everything that is seen, without the spaces and the line breaks that wrapping changes. */
export const seenText = ({ texts }: Markup): string => texts.join('').replace(/\s+/g, '');
