import type { MenuItem } from 'oak-format/engine/analysis/types.js';
import { Glyph } from '../../ui/Glyph';
import { nameInFile } from './menu-rows';

interface MenuWordsProps {
  item: MenuItem;
  /** In place of its help. */
  isBare?: boolean;
}

/** What an item of the menu says: its title for a person, its name in the file and a short help. */
export function MenuWords({ item, isBare = false }: MenuWordsProps) {
  const { label, title, help } = item;
  const name = nameInFile(item);
  return (
    <>
      <span className={`min-w-0 truncate ${title === undefined ? 'font-mono text-[.94em]' : ''}`}>{title ?? label}</span>
      {name !== undefined && <code className="min-w-0 truncate font-mono text-[.84em] text-muted">{name}</code>}
      <span className="min-w-0 flex-1 truncate text-right text-[.88em] text-muted">{isBare ? '' : help}</span>
    </>
  );
}

export const OpensMark = () => <Glyph name="chevron" className="size-3.5 flex-none -rotate-90 text-muted" />;
