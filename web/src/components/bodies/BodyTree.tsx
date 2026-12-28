import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import type { BodyNode } from 'oak-format/engine/model/data/body/types.js';
import { TOUCH_TARGET } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { MASK, nodeText, TREE_PAGE, treeRows, type TreeRow } from './body-view';

function summary(node: BodyNode): string {
  const texts = bodiesPanelTexts();
  const count = node.children?.length ?? 0;
  return node.kind === 'list' ? `[ ${texts.items(count)} ]` : `{ ${texts.keys(count)} }`;
}

export function BodyTree({ tree, revealed }: { tree: BodyNode; revealed: boolean }) {
  const texts = bodiesPanelTexts();
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map());
  const [active, setActive] = useState('0');
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef(false);
  const rows = useMemo(() => treeRows(tree, { toggled, limits, revealed }), [tree, toggled, limits, revealed]);
  const at = Math.max(0, rows.findIndex((row) => row.id === active));
  const current = rows[at];

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    list.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [active, rows]);

  const go = (row: TreeRow | undefined): void => {
    if (!row) return;
    moved.current = true;
    setActive(row.id);
  };
  const toggle = (row: TreeRow, open = !row.open): void => {
    if (row.expandable) setToggled(new Map(toggled).set(row.id, open));
  };
  const press = (row: TreeRow): void => {
    if (row.rest === undefined) return toggle(row);
    const parent = row.parent ?? '0';
    setLimits(new Map(limits).set(parent, (limits.get(parent) ?? TREE_PAGE) + TREE_PAGE * 5));
    moved.current = true;
  };

  const onKey = (e: KeyboardEvent<HTMLUListElement>): void => {
    if (!current) return;
    const actions: Readonly<Record<string, () => void>> = {
      ArrowDown: () => go(rows[at + 1]),
      ArrowUp: () => go(rows[at - 1]),
      Home: () => go(rows[0]),
      End: () => go(rows.at(-1)),
      ArrowRight: () => (current.open ? go(rows[at + 1]) : toggle(current, true)),
      ArrowLeft: () => (current.open ? toggle(current, false) : go(rows.find((row) => row.id === current.parent))),
      Enter: () => press(current),
      ' ': () => press(current),
    };
    const action = Object.hasOwn(actions, e.key) ? actions[e.key] : undefined;
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };

  return (
    <ul ref={list} role="tree" aria-label={texts.tree} className="m-0 list-none p-1.5 font-mono text-xs leading-5" onKeyDown={onKey}>
      {rows.map((row) => {
        const secret = row.node.private && !revealed;
        return (
          <li
            key={row.id}
            role="treeitem"
            aria-level={row.depth + 1}
            aria-expanded={row.expandable ? row.open : undefined}
            tabIndex={row.id === (current?.id ?? '0') ? 0 : -1}
            style={{ paddingLeft: `${row.depth * 14 + 4}px` }}
            className={`flex cursor-pointer items-center gap-1 rounded focus-visible:outline-2 focus-visible:outline-brand hover:bg-soft ${TOUCH_TARGET}`}
            onClick={() => {
              setActive(row.id);
              press(row);
            }}
          >
            {row.rest !== undefined ? (
              <span className="pl-4 text-action">{texts.more(row.rest)}</span>
            ) : (
              <>
                <span aria-hidden className="w-3 flex-none text-muted">
                  {row.expandable && <Glyph name="chevron" className={`size-3 ${row.open ? '' : '-rotate-90'}`} />}
                </span>
                <span className="flex-none text-[#8c3a12] dark:text-[#ff9a66]">{row.node.key ?? (row.depth === 0 ? texts.root : `${row.id.slice(row.id.lastIndexOf('/') + 1)}`)}</span>
                <span aria-hidden className="text-muted">
                  :
                </span>
                {secret ? (
                  <span aria-label={texts.hidden} title={texts.hidden} className="font-bold text-muted">
                    {MASK}
                  </span>
                ) : (
                  <span className={`min-w-0 break-all ${row.node.children ? 'text-muted' : ''}`}>{row.node.children ? summary(row.node) : nodeText(row.node).slice(0, 300)}</span>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
