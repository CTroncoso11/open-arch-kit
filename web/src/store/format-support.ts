import { FORMAT_MAX } from 'oak-format/engine/model/look/rules.js';
import { isObject } from 'oak-format/engine/model/model.js';

/* A file written for a newer Oak cannot be read here, and a page that loads again can know how to. */

const NOT_HEADER = /^\s*(#.*)?$/;
const IN_QUOTES = /"(?:[^"\\]|\\.)*"/g;

function formatInJson(text: string): unknown {
  if (!text.includes('"format"')) return undefined;
  try {
    const file: unknown = JSON.parse(text);
    return isObject(file) ? file.format : undefined;
  } catch {
    return undefined;
  }
}

function formatInHeader(text: string): number | undefined {
  const header = text.split(/\r?\n/).find((line) => !NOT_HEADER.test(line));
  const found = /\sformat\s*:?\s*(\d+)/.exec(header?.replace(IN_QUOTES, '') ?? '');
  return found ? Number(found[1]) : undefined;
}

/** Whether the file asks for a format that this page does not know. */
export function formatTooNew(text: string): boolean {
  const format = text.trimStart().startsWith('{') ? formatInJson(text) : formatInHeader(text);
  return typeof format === 'number' && format > FORMAT_MAX;
}
