import { useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { runUi } from '../../commands/run';
import { DefinitionRow } from '../shell/DefinitionRow';
import { DropLine, MoveButtons, SortHandle } from '../ui/SortParts';
import { useSortRows } from '../ui/useSortRows';
import { countUses, styleName, type PanelLevel } from './look';
import { useStylesPanel } from './store';
import { StyleSample } from './StyleSample';
import { useRemoval } from './useRemoval';

const texts = inspectorTexts().styles;

interface StyleListProps {
  file: JsonObject;
  level: PanelLevel;
  title: string;
  paged: boolean;
  colors: Definitions['colors'];
  /** The page on the canvas has its own style with that name. */
  isReplaced: (selector: string) => boolean;
  locked: boolean;
}

/** The styles of one level from the weakest to the strongest, with what each one looks like and how many elements use it. */
export function StyleList({ file, level, title, paged, colors, isReplaced, locked }: StyleListProps) {
  const [said, setSaid] = useState('');
  const { styles } = level;
  const place = paged ? { level: level.level } : {};
  const sort = useSortRows<HTMLUListElement>(styles.map(({ selector }) => selector), level.styles, (from, to) => {
    const selector = styles[from]?.selector;
    if (selector === undefined || !runUi('style_rule', { action: 'move_style', name: selector, to, ...place }).changed) return false;
    setSaid(texts.moved(styleName(selector), to + 1));
    return true;
  });
  const removal = useRemoval({ kind: 'styles', file, level, paged });
  return (
    <>
      <ul ref={sort.list} aria-label={title} className={`m-0 flex list-none flex-col gap-1.5 p-0 ${sort.dragging === undefined ? '' : 'select-none'}`}>
        {styles.map(({ selector, rule }, i) => {
          const name = styleName(selector);
          return (
            <DefinitionRow
              key={selector}
              editKey={`${level.level} ${selector}`}
              editLabel={texts.edit(name)}
              onEdit={() => useStylesPanel.getState().edit({ name: selector, level: level.level })}
              handle={
                <>
                  <DropLine mark={sort.markOf(i)} />
                  {!locked && <SortHandle sort={sort} index={i} title={texts.drag} />}
                </>
              }
              dragged={sort.dragging === i}
              sample={<StyleSample selector={selector} rule={rule} colors={colors} />}
              name={name}
              about={texts.uses(countUses(file, level, selector))}
              note={isReplaced(selector) ? texts.replaced : undefined}
              locked={locked}
              buttons={
                <>
                  <MoveButtons sort={sort} index={i} count={styles.length} up={texts.moveUp(name)} down={texts.moveDown(name)} />
                  {removal.button(selector)}
                </>
              }
              question={removal.question(selector)}
            />
          );
        })}
      </ul>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}
