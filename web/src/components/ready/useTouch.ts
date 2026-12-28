import { useEffect } from 'react';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { ActionTarget } from 'oak-format/engine/model/scene/data.js';
import type { ReadyDrawing, ReadyRoles } from '../../../../src/model/scene/ready/index.ts';
import { pieceIndex, type PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { targetsOf } from '../canvas/player/targets';
import { withRole, type ReadyItem } from './pieces';
import { useReady } from './store';

const t = readyPanelTexts();

/** What is selected on the canvas, as `ready_apply` names it. */
export function touched(doc: JsonObject): string[] {
  return targetsOf(doc, useSelection.getState().selection, pieceIndex(doc)).map((target) => (typeof target === 'string' ? target : `${target.from}->${target.to}`));
}

/** The piece or the connection with that name; undefined when it is not in the diagram. */
export function namedIn(index: PieceIndex, name: string): ActionTarget | undefined {
  if (index.piece(name)) return name;
  const [from, to] = name.split('->');
  return from !== undefined && to !== undefined && index.edge(from, to) ? { from, to } : undefined;
}

/** The ones that a motion can move; a line only takes some of them. */
export function fitting(item: ReadyItem, found: readonly string[], { pieces }: ReadyDrawing): string[] {
  const isBox = (target: string): boolean => pieces.some(({ id }) => id === target);
  return found.filter((target) => isBox(target) || (item.suits !== 'box' && target.includes('->')));
}

/** A press on the drawing says where the chosen piece goes. */
export function useTouch(item: ReadyItem | undefined, doc: JsonObject | undefined, drawing: ReadyDrawing, roles: ReadyRoles): void {
  const selection = useSelection((s) => s.selection);
  useEffect(() => {
    if (!item || !doc || selection.kind === 'none') return;
    const { asking, change } = useReady.getState();
    const needed = item.roles.filter((role) => !role.optional);
    const role = asking ?? (needed.length === 1 ? needed[0]?.id : undefined);
    if (item.kind !== 'motion' && role === undefined) return;
    const found = fitting(item, touched(doc), drawing);
    const box = found.find((target) => drawing.pieces.some(({ id }) => id === target));
    // The same piece can be pressed again, to see it once more.
    useSelection.getState().clear();
    if (item.kind === 'motion' && found.length > 0) change({ targets: found });
    else if (role !== undefined && box !== undefined) change({ roles: withRole(roles, role, box), asking: undefined });
    else useUi.getState().notify(item.kind === 'motion' ? t.onlyBoxes : t.notHere, 'bad');
    // Only a new press is an answer.
  }, [selection]);
}
