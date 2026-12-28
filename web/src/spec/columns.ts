import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';

const KEYS = new Set(['pk', 'fk', 'uk']);
const NULLABLE = 'null';

/** ER columns as editable text: one per line, `name type pk|fk|uk null # note`. */
export function columnsToText(columns: Json | undefined): string {
  if (!Array.isArray(columns)) return '';
  return columns
    .filter(isObject)
    .map((c) => {
      const words = [c.name, c.type, c.key, c.nullable === true ? NULLABLE : undefined].filter((w): w is string => typeof w === 'string' && w !== '');
      const note = typeof c.note === 'string' && c.note ? ` # ${c.note}` : '';
      return words.join(' ') + note;
    })
    .join('\n');
}

function parseColumn(line: string): JsonObject | undefined {
  const hash = line.indexOf('#');
  const note = hash >= 0 ? line.slice(hash + 1).trim() : '';
  const [name, ...rest] = (hash >= 0 ? line.slice(0, hash) : line).trim().split(/\s+/).filter(Boolean);
  if (name === undefined) return undefined;
  const col: JsonObject = { name };
  const type = rest.filter((w) => !KEYS.has(w.toLowerCase()) && w.toLowerCase() !== NULLABLE).join(' ');
  const key = rest.find((w) => KEYS.has(w.toLowerCase()));
  if (type) col.type = type;
  if (key) col.key = key.toLowerCase();
  if (rest.some((w) => w.toLowerCase() === NULLABLE)) col.nullable = true;
  if (note) col.note = note;
  return col;
}

/** Inverse of columnsToText; blank lines are skipped. */
export function textToColumns(text: string): JsonObject[] {
  return text.split('\n').map(parseColumn).filter((c): c is JsonObject => c !== undefined);
}
