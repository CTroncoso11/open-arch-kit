import { useEffect, useRef, useState, type ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { usesOf } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { useRemoval } from '../styles/useRemoval';
import { DefinitionRow } from '../shell/DefinitionRow';
import { placesOf, type PanelLevel } from '../styles/look';
import { IconButton } from '../ui/IconButton';
import { Glyph } from '../ui/Glyph';
import { copyMotion, freeName, motionsOf } from './motions';
import { RowSample } from './RowSample';
import { useMotionPanel } from './store';

const t = motionPanelTexts();
const common = inspectorTexts().styles;

interface MotionRowProps {
  name: string;
  motion: MotionDefinition;
  colors: Definitions['colors'];
  editKey: string;
  places: number;
  note: string | undefined;
  locked: boolean;
  buttons: ReactNode;
  question: ReactNode;
  onEdit: () => void;
}

function MotionRow({ name, motion, colors, places, ...row }: MotionRowProps) {
  return (
    <DefinitionRow
      {...row}
      editLabel={t.edit(name)}
      name={name}
      sample={<RowSample motion={motion} colors={colors} />}
      about={[t.length(motion.durationMs), t.points(motion.frames.length), common.places(places)]}
    />
  );
}

interface MotionListProps {
  file: JsonObject;
  level: PanelLevel;
  levels: readonly PanelLevel[];
  title: string;
  paged: boolean;
  colors: Definitions['colors'];
  /** The page on the canvas has its own animation with that name. */
  isReplaced: (name: string) => boolean;
  locked: boolean;
  onRemoved: () => void;
}

/** The animations of one level: each one plays while it is in sight. */
export function MotionList({ file, level, levels, title, paged, colors, isReplaced, locked, onRemoved }: MotionListProps) {
  const [said, setSaid] = useState('');
  const list = useRef<HTMLUListElement>(null);
  /** The copy that was just made: the keyboard goes to it. */
  const made = useRef<string>(undefined);
  const motions = motionsOf(level);
  const removal = useRemoval({ kind: 'motions', file, level, paged, onRemoved });
  const keyOf = (name: string): string => `${level.level} ${name}`;

  useEffect(() => {
    const row = made.current && list.current?.querySelector<HTMLElement>(`[data-edit="${made.current}"]`);
    if (!row) return;
    made.current = undefined;
    row.focus();
  });

  const duplicate = (name: string, motion: MotionDefinition): void => {
    const copy = freeName(levels, name);
    made.current = keyOf(copy);
    if (copyMotion(level, paged, copy, motion)) setSaid(t.duplicated(name, copy));
    else made.current = undefined;
  };
  return (
    <>
      <ul ref={list} aria-label={title} className="m-0 flex list-none flex-col gap-1.5 p-0">
        {Object.entries(motions).map(([name, motion]) => (
          <MotionRow
            key={name}
            name={name}
            motion={motion}
            colors={colors}
            editKey={keyOf(name)}
            places={placesOf(file, usesOf(file, level.place.at, 'motions', name)).length}
            note={isReplaced(name) ? common.replaced : undefined}
            locked={locked}
            onEdit={() => useMotionPanel.getState().edit({ name, level: level.level })}
            buttons={
              <>
                <IconButton variant="ghost" label={t.duplicate(name)} onClick={() => duplicate(name, motion)}>
                  <Glyph name="duplicate" className="size-4" />
                </IconButton>
                {removal.button(name)}
              </>
            }
            question={removal.question(name)}
          />
        ))}
      </ul>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}
