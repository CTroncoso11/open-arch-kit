import { remoteMcpTexts } from '../i18n/remote-mcp.js';

/** Four times the largest .oak of our own; the slowest text of this size takes about 8 s. */
const TEXT_MAX = 150_000;
/** An own icon goes in one line, and it has up to 32 KB. */
const LINE_MAX = 50_000;
/** What 5000 pieces with a long label take, and all the own icons that a file may have. */
const ALL_MAX = 300_000;
/** Lists, objects and what is in them: 5000 pieces with a dozen fields each. */
const VALUES_MAX = 80_000;

const isJson = (text: string): boolean => text.trimStart().startsWith('{');

function longestLine(text: string): number {
  let longest = 0;
  for (let from = 0; from <= text.length; ) {
    const end = text.indexOf('\n', from);
    const to = end === -1 ? text.length : end;
    longest = Math.max(longest, to - from);
    from = to + 1;
  }
  return longest;
}

/** Why what an app over the internet sends is too long to be read, or undefined. It is seen before any process works on it. */
export function tooLong(params: unknown): string | undefined {
  const left = [params];
  let all = 0;
  let values = 0;
  while (left.length > 0) {
    const value = left.pop();
    values += 1;
    if (values > VALUES_MAX) return remoteMcpTexts().manyValues(VALUES_MAX);
    if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        if (!Array.isArray(value)) all += key.length;
        left.push(inner);
      }
    }
    if (typeof value !== 'string') continue;
    if (value.length > TEXT_MAX) return remoteMcpTexts().longText(value.length, TEXT_MAX);
    const line = isJson(value) ? 0 : longestLine(value);
    if (line > LINE_MAX) return remoteMcpTexts().longLine(line, LINE_MAX);
    all += value.length;
  }
  return all > ALL_MAX ? remoteMcpTexts().longText(all, ALL_MAX) : undefined;
}
