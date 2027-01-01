import { isObject } from '../model/index.js';
import type { Data } from './result.js';

/** What was taken from a field of an answer: its name, and how long it was (letters of a text, items of a list). */
interface Cut {
  field: string;
  length: number;
}

interface Long extends Cut {
  path: string[];
  value: string | unknown[];
  /** What it takes in the JSON. */
  size: number;
}

const TOO_LONG = 'The answer is too long to be given. Ask for a part of it.';

const sizeOf = (value: unknown): number => JSON.stringify(value).length;
const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

/** The texts and the lists of an answer, also those of the objects inside it, but not what is in a list. */
function longsIn(data: Data, path: string[] = []): Long[] {
  return Object.entries(data).flatMap(([key, value]) => {
    const at = [...path, key];
    if (typeof value === 'string' || Array.isArray(value)) return [{ path: at, field: at.join('.'), length: value.length, value, size: sizeOf(value) }];
    return isObject(value) ? longsIn(value, at) : [];
  });
}

function withValue(data: Data, [key = '', ...rest]: readonly string[], value: unknown): Data {
  const inner = data[key];
  return { ...data, [key]: rest.length > 0 && isObject(inner) ? withValue(inner, rest, value) : value };
}

/** The start of a text or a list that takes up to `room` in the JSON. */
function startOf(value: string | unknown[], room: number): string | unknown[] {
  let [fits, over] = [0, value.length + 1];
  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);
    if (sizeOf(value.slice(0, middle)) <= room) fits = middle;
    else over = middle;
  }
  // Not half of a letter that takes two.
  return value.slice(0, typeof value === 'string' && isHigh(value.charCodeAt(fits - 1)) ? fits - 1 : fits);
}

const cutsOf = ([cut, ...moreCut]: readonly Cut[]): Data => ({ ...(cut ? { cut } : {}), ...(moreCut.length > 0 ? { moreCut } : {}) });

/** The data of an answer in `max` letters of JSON: what is longest in it loses its end, and `cut` says so. Undefined when that is not enough. */
function fittedData(data: Data, max: number): Data | undefined {
  const cuts: Cut[] = [];
  let left = data;
  for (const { path, field, length, value, size } of longsIn(data).sort((a, b) => b.size - a.size)) {
    cuts.push({ field, length });
    const around = sizeOf({ ...left, ...cutsOf(cuts) }) - size;
    left = withValue(left, path, startOf(value, max - around));
    const fitted = { ...left, ...cutsOf(cuts) };
    if (sizeOf(fitted) <= max) return fitted;
  }
  return undefined;
}

const isImage = (item: unknown): boolean => isObject(item) && item.type === 'image';
const imageSize = (item: unknown): number => (isObject(item) && isImage(item) && typeof item.data === 'string' ? item.data.length : 0);

/**
 * The result of a tool as its text and its images, together, fit in `max`. The text and `structuredContent` are the
 * same data, and a client reads only one of them, so each is measured alone.
 */
export function fitResult(result: Data, max: number): Data {
  const { content, structuredContent: data } = result;
  if (!Array.isArray(content)) return result;
  const room = max - content.reduce<number>((sum, item) => sum + imageSize(item), 0);
  if (!isObject(data)) {
    // The protocol itself answers with text alone when the arguments are wrong.
    return { ...result, content: content.map((item: unknown) => (isObject(item) && typeof item.text === 'string' ? { ...item, text: item.text.slice(0, Math.max(0, room)) } : item)) };
  }
  if (sizeOf(data) <= room) return result;
  const fitted = fittedData(data, room);
  const given = fitted ?? { error: { code: 'failed', message: TOO_LONG } };
  const images = fitted ? content.filter(isImage) : [];
  return { ...result, content: [{ type: 'text', text: JSON.stringify(given) }, ...images], structuredContent: given, ...(fitted ? {} : { isError: true }) };
}
