import { useMemo } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import type { Cell, Cells } from 'oak-format/engine/model/data/types.js';
import { SHOW_WITHS } from 'oak-format/engine/model/kinds.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { pieceIndex, type PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { useParsedDoc } from '../../../store/doc';
import { useWorkspace } from '../../../store/workspace';
import { propertyLabel } from '../../inspector/PropertyField';
import { useDefinitions } from '../../styles/look';
import { dataOf, useEditedPlace } from './edited-case';
import { pieceNames, type PieceNames } from './targets';

const texts = animationTexts();

const NO_DOC: JsonObject = {};

export interface Pieces {
  doc: JsonObject;
  index: PieceIndex;
  names: PieceNames;
  definitions: Definitions;
  /** What `value` can change. */
  data: readonly CaseDatum[];
}

/** The pieces of the open diagram, their names, and the definitions and the data that its actions use. */
export function usePieces(): Pieces {
  const doc = useParsedDoc() ?? NO_DOC;
  const vocab = useWorkspace((s) => s.vocab);
  const definitions = useDefinitions();
  const place = useEditedPlace();
  return useMemo(() => {
    const index = pieceIndex(doc);
    return { doc, index, names: pieceNames(doc, vocab, index, definitions.values), definitions, data: dataOf(doc, place) };
  }, [doc, vocab, definitions, place]);
}

const fields = playTexts().fields;
/** A cell as a person reads it. */
export const cellText = (cell: Cell): string => (cell === null ? fields.none : typeof cell === 'boolean' ? (cell ? fields.yes : fields.no) : typeof cell === 'number' ? cell.toLocaleString(uiLang(), { useGrouping: false }) : cell);
const cellsText = (cells: Cells): string => inList(Object.entries(cells).map(([name, cell]) => `${name} ${cellText(cell)}`));

export const inList = (words: readonly string[]): string => (words.length > 1 ? words.join(', ') : (words[0] ?? ''));

/** An action in a few words, without its kind. */
export function sayAction(action: Action, { names, definitions }: Pick<Pieces, 'names' | 'definitions'>): string {
  const { say } = texts.actions;
  switch (action.do) {
    case 'send':
      return say.send(definitions.packets?.[action.packet]?.label ?? action.packet, action.path.map(names.piece).join(' → '));
    case 'play':
      return say.play(action.motion, names.target(action.on));
    case 'set':
      return say.set(names.target(action.on), inList([...Object.keys(action.look ?? {}).map((key) => propertyLabel(key).toLowerCase()), ...Object.entries(action.metrics ?? {}).map(([name, value]) => `${name} ${value.toLocaleString(uiLang())}`)]));
    case 'show':
    case 'hide':
      return inList(action.on.map(names.target));
    case 'count': {
      const written = (value: number): string => `${action.before ?? ''}${value.toLocaleString(uiLang())}${action.after ?? ''}`;
      return say.count(names.piece(action.on), written(action.from), written(action.to));
    }
    case 'write':
      return say.write(names.piece(action.on), action.text);
    case 'camera':
      return action.to !== undefined ? say.camera.to(names.piece(action.to)) : action.follow !== undefined ? say.camera.follow(definitions.packets?.[action.follow]?.label ?? action.follow) : say.camera.all;
    case 'insert':
      return say.rows(action.data, inList(action.row.map(cellText)));
    case 'update':
      return say.rows(action.data, `${cellText(action.key)}: ${cellsText(action.cells)}`);
    case 'delete':
      return say.rows(action.data, cellText(action.key));
    case 'select':
      return say.rows(action.data, cellsText(action.where));
    case 'data':
      return say.data(definitions.packets?.[action.packet]?.label ?? action.packet, action.title ?? inList(Object.keys(action.fields ?? {})));
    case 'value':
      return say.value(action.data, cellText(action.to));
    case 'run':
      return say.run(action.effect, names.target(action.on));
  }
}

const isShowWith = (name: string): boolean => SHOW_WITHS.some((known) => known === name);

/** Whether something that the action names is not in the file any more. */
export function isBroken(action: Action, { names, definitions, data }: Pick<Pieces, 'names' | 'definitions' | 'data'>): boolean {
  switch (action.do) {
    case 'send':
      return !Object.hasOwn(definitions.packets ?? {}, action.packet) || action.path.slice(1).some((to, i) => !names.exists({ from: action.path[i] ?? to, to }));
    case 'play':
      return !Object.hasOwn(definitions.motions ?? {}, action.motion) || !names.exists(action.on);
    case 'set':
    case 'count':
    case 'write':
      return !names.exists(action.on);
    case 'show':
    case 'hide':
      return action.on.some((target) => !names.exists(target)) || (action.with !== undefined && !isShowWith(action.with) && !Object.hasOwn(definitions.transitions ?? {}, action.with));
    case 'camera':
      return (action.to !== undefined && !names.exists(action.to)) || (action.follow !== undefined && !Object.hasOwn(definitions.packets ?? {}, action.follow));
    case 'data':
      return !Object.hasOwn(definitions.packets ?? {}, action.packet);
    case 'value':
      return !data.some(({ name }) => name === action.data);
    case 'run':
      return !Object.hasOwn(definitions.effects ?? {}, action.effect) || !names.exists(action.on);
    default:
      return !Object.hasOwn(definitions.datasets ?? {}, action.data);
  }
}
