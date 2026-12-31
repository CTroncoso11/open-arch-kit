const NAME = String.raw`("(?:[^"]|"")+"|\[(?:[^\]]|\]\])+\]|` + '`(?:[^`]|``)+`' + String.raw`|[\p{L}_][\p{L}\p{N}_$]*)`;
const NOT_NULL = new RegExp(String.raw`^[\s(]*${NAME}\s+IS\s+NOT\s+NULL[\s)]*(?:$|AND(?=[\s(]))`, 'iu');

const bare = (name: string): string => {
  const close = name.at(-1) ?? '';
  return /^["`[]/.test(name) ? name.slice(1, -1).replaceAll(close + close, close) : name;
};

/**
 * Whether the condition of a unique index only leaves out rows where one of its own columns is empty. A foreign key
 * over those columns points nowhere in these rows, so the index still says that each parent has one child at most.
 */
export function onlyNotNull(filter: string, columns: readonly string[], sameName: (a: string, b: string) => boolean): boolean {
  let rest = filter.trim();
  if (rest === '') return false;
  while (rest !== '') {
    const match = NOT_NULL.exec(rest);
    const name = bare(match?.[1] ?? '');
    if (!match || !columns.some((column) => sameName(column, name))) return false;
    rest = rest.slice(match[0].length).trim();
  }
  return true;
}
