import type { islesEs } from '../../../../../src/i18n/es/isles.ts';
import type { GlyphName } from '../../ui/Glyph';
import type { BadgeTone } from '../../ui/Isle';

export type ActionId = keyof (typeof islesEs)['actions'];
export type ActionGroup = keyof (typeof islesEs)['groups'];

/** One thing that the editor does. Every bar, menu, the search and the list of shortcuts show it from here. */
export interface Action {
  id: ActionId;
  group: ActionGroup;
  name: string;
  glyph: GlyphName;
  keys?: string;
  /** For what is on or off. */
  on?: boolean;
  /** What it has now, as the theme. */
  value?: string;
  badge?: number;
  /** The name with what the badge says, for who does not see it. */
  counted?: string;
  /** How serious what the badge counts is; without it, it is only something that waits. */
  tone?: BadgeTone;
  disabled?: boolean;
  /** Why it is off. */
  why?: string;
  /** It does not exist here: no server, no diagram of this kind. */
  hidden?: boolean;
  run: () => void;
}

export type Actions = Readonly<Record<ActionId, Action>>;
