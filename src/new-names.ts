const MAX_FILE_NAME = 80;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

const sameName = (name: string): string => name.normalize('NFC').toLowerCase();
const cut = (text: string, max: number): string => [...text].slice(0, max).join('').trimEnd();

/** `name` when nobody has it, else `name (2)`, `name (3)`…: the first free one, without telling capitals apart. */
export function numbered(name: string, taken: Iterable<string>, max = 200): string {
  const used = new Set([...taken].map(sameName));
  if (!used.has(sameName(name))) return name;
  const [, stem = name, from = '1'] = /^(.+) \((\d{1,6})\)$/.exec(name) ?? [];
  for (let n = Number(from) + 1; ; n++) {
    const tail = ` (${n})`;
    const next = cut(stem, max - tail.length) + tail;
    if (!used.has(sameName(next))) return next;
  }
}

/** What the person typed as a file name every system accepts: capitals, accents and spaces stay, folders do not. */
export function fileNameOf(text: string, fallback: string): string {
  const clean = text
    .normalize('NFC')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\p{C}/gu, '')
    .replace(/^[\s.-]+/, '');
  const name = cut(clean, MAX_FILE_NAME).replace(/[\s.-]+$/, '');
  return !name || RESERVED.test(name.split('.')[0] ?? '') ? fallback : name;
}

/** A diagram that shows a title shows the document's; blank ones start without any. */
export const withTitle = <T extends object>(content: T, title: string): T => ('title' in content && typeof content.title === 'string' ? { ...content, title } : content);
