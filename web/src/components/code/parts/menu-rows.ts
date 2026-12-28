import type { MenuItem } from 'oak-format/engine/analysis/types.js';

export interface MenuRow {
  item: MenuItem;
  /** Its place in the whole menu. */
  index: number;
}

export interface MenuGroup {
  title: string;
  rows: MenuRow[];
}

/** The items that go together, in their order. */
export function menuGroups(items: readonly MenuItem[]): MenuGroup[] {
  const groups: MenuGroup[] = [];
  items.forEach((item, index) => {
    const title = item.group ?? '';
    const last = groups.at(-1);
    if (last?.title === title) last.rows.push({ item, index });
    else groups.push({ title, rows: [{ item, index }] });
  });
  return groups;
}

/** What the file calls it, when that says something more than its title. */
export const nameInFile = ({ label, title }: MenuItem): string | undefined => (title === undefined || title.toLowerCase() === label.toLowerCase() ? undefined : label);
