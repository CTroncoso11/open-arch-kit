import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { dataEditorTexts } from '../../../../src/i18n/data-editor.ts';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { dataIn } from 'oak-format/engine/model/data/case-data.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { docKind } from 'oak-format/engine/model/ops.js';
import { levelsOf } from '../../../../src/model/look/edit.ts';
import { runUiAll } from '../../commands/run';
import { currentDoc, currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { BODY_STARTS } from '../bodies/commands';
import { pieceNames } from '../canvas/player/targets';
import { casesOf, freeId } from '../cases/case-edit';
import { definitionsNow, panelLevels, type StyleLevel } from '../styles/look';
import { blankTable, canHold, freeEndpointId, holdersOf, runEndpoint, showTableCall } from './commands';
import { tableSaid } from './data-presses';
import { allPieces } from './data-rows';
import type { DataKind, DatumKey } from './kinds';
import { useDataPanel } from './store';

/* What «Agregar dato» makes: something with a free name, in one undo step, ready to be written over. */

interface At {
  level?: StyleLevel;
  box?: string;
  caseId?: string;
}

/** Whether a new one can go in a box; the others are where a packet takes them. */
export const hasPlaceInBox = (kind: DataKind): boolean => kind === 'value' || kind === 'table' || kind === 'endpoint';

/** Why a kind of datum cannot be added; undefined when it can. The page on the canvas can be another file, and then it has no `doc`: what is for all the pages does not need one. */
export function whyNot(kind: DataKind, file: JsonObject | undefined, doc: JsonObject | undefined): string | undefined {
  const t = dataEditorTexts();
  if (!file) return t.noDiagram;
  if (kind !== 'value' && kind !== 'endpoint') return undefined;
  if (!doc || docKind(doc) === undefined) return t.noDiagram;
  if (kind === 'value') return undefined;
  if (doc.type !== 'architecture') return t.onlyArchitecture;
  return holdersOf(doc, allPieces(doc), 'endpoint').length === 0 ? t.needsBox : undefined;
}

const LISTS = { packet: 'packets', body: 'bodies', table: 'datasets' } as const;

function makeDefined(kind: keyof typeof LISTS, file: JsonObject, doc: JsonObject | undefined, { level: asked = 'page', box }: At): DatumKey | undefined {
  const taken = levelsOf(file).flatMap(({ owner }) => {
    const list = owner[LISTS[kind]];
    return isObject(list) ? Object.keys(list) : [];
  });
  const name = freeId(dataEditorTexts().newNames[kind], taken);
  const level = panelLevels(file, useDoc.getState().page).some((found) => found.level === asked) ? asked : 'file';
  const index = doc && allPieces(doc);
  const piece = box === undefined ? undefined : index?.piece(box);
  const holder = kind === 'table' && doc && box !== undefined && canHold(doc, piece, 'table') ? box : undefined;
  const calls = {
    packet: [{ name: 'packet_define', args: { action: 'set_packet', name, level, packet: {} } }],
    body: [{ name: 'body_edit', args: { action: 'create', name, level, format: 'json', text: BODY_STARTS.json } }],
    table: [
      { name: 'dataset_edit', args: { ...blankTable(dataPanelTexts().newColumn), name, level } },
      ...(holder === undefined ? [] : [showTableCall(holder, name)]),
    ],
  };
  if (!runUiAll(calls[kind], { keepSelection: true }).changed) return undefined;
  const before = piece?.element.table;
  if (doc && holder !== undefined && before !== undefined) useUi.getState().notify(tableSaid(name, pieceNames(doc, useWorkspace.getState().vocab, index, definitionsNow().values).piece(holder), before), 'good');
  return { kind, name, level };
}

/** In the case that is asked for, in that of the value that is open or in the first one; a diagram without cases gets one. */
function makeValue(doc: JsonObject, { box, caseId }: At): DatumKey | undefined {
  const t = casesPanelTexts().cases;
  const { editing } = useDataPanel.getState();
  const wanted = caseId ?? (editing?.kind === 'value' ? editing.caseId : undefined);
  const cases = casesOf(doc);
  const found = cases.find(({ id }) => id === wanted) ?? cases[0];
  const id = found?.id ?? `${t.newName}-1`;
  const held = dataIn(doc, id);
  const name = freeId(t.newData, held.map((datum) => datum.name));
  const seen = held.flatMap((datum) => (datum.place ? [[datum.name, datum.place] as const] : []));
  const args = {
    id,
    data: Object.fromEntries([...held.map((datum) => [datum.name, datum.value] as const), [name, 1] as const]),
    ...(box !== undefined && allPieces(doc).piece(box)?.role === 'node' ? { seen: Object.fromEntries([...seen, [name, { on: box }] as const]) } : {}),
  };
  const call = { name: 'scenario_edit', args: found ? { action: 'set', ...args } : { action: 'add', title: t.newTitle(1), ...args } };
  return runUiAll([call], { keepSelection: true }).changed ? { kind: 'value', caseId: id, name } : undefined;
}

/** In the box that is asked for, or in the first one. */
function makeEndpoint(doc: JsonObject, { box: asked }: At): DatumKey | undefined {
  const texts = inspectorTexts().service;
  const index = allPieces(doc);
  const boxes = holdersOf(doc, index, 'endpoint');
  const box = asked ?? boxes[0];
  if (box === undefined || !boxes.includes(box)) {
    useUi.getState().notify(dataEditorTexts().notInBox, 'bad');
    return undefined;
  }
  const id = freeEndpointId(index, box, texts.newId);
  return runEndpoint(box, id, { action: 'add', method: 'GET', url: texts.newPath }).changed ? { kind: 'endpoint', box, id } : undefined;
}

/** Makes a datum with a free name, as one undo step; undefined when it could not, and then it said why. */
export function makeDatum(kind: DataKind, at: At = {}): DatumKey | undefined {
  const file = currentFileDoc();
  const doc = currentDoc();
  const reason = whyNot(kind, file, doc);
  if (reason !== undefined) useUi.getState().notify(reason, 'bad');
  if (!file || reason !== undefined) return undefined;
  if (kind !== 'value' && kind !== 'endpoint') return makeDefined(kind, file, doc, at);
  return doc && (kind === 'value' ? makeValue(doc, at) : makeEndpoint(doc, at));
}
