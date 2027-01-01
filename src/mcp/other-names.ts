import { dslTexts } from 'oak-format/engine/i18n/dsl.js';

const FORMAT = '`format 6` on the first line of a new diagram; in a file that has a format, leave its number';
const FILL = `\`fill\` (with ${FORMAT})`;
const STROKE = `\`stroke\` (with ${FORMAT})`;
const EITHER = `\`fill\` for the background or \`stroke\` for the border (with ${FORMAT})`;

/** Names from other languages that an agent writes by habit, and the ones of Oak. */
const OF_BOX: Readonly<Record<string, string>> = { color: EITHER, background: FILL, backgroundColor: FILL, bg: FILL, border: STROKE, borderColor: STROKE, style: EITHER };
const OF_LINE: Readonly<Record<string, string>> = { stroke: '`color`', fill: '`color`', style: '`line: dashed`, `line: dotted` or `line: solid`', width: '`weight`' };
const BOXES: readonly string[] = ['nodes', 'entities', 'classes', 'states'];
const LINES: readonly string[] = ['edges', 'relations', 'transitions'];

const unknownStart = (key: string): string => dslTexts().context.unknownField(key, '\0', '').split('\0')[0] ?? '';

/** What to write in place of a field that does not exist, when the message does not say it; empty when it is not known. */
export function otherName(path: string, message: string): string {
  const [list = '', , key = ''] = path.split('.').slice(-3);
  const names = BOXES.includes(list) ? OF_BOX : LINES.includes(list) ? OF_LINE : {};
  const name = Object.hasOwn(names, key) ? names[key] : undefined;
  return name !== undefined && message.startsWith(unknownStart(key)) && !message.includes('→') ? ` → write ${name}` : '';
}
