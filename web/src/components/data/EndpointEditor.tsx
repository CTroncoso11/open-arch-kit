import { useId } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import { dataEditorTexts } from '../../../../src/i18n/data-editor.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { HTTP_METHODS } from 'oak-format/engine/model/data/types.js';
import type { Json } from 'oak-format/engine/model/model.js';
import { runUi } from '../../commands/run';
import { BodyViewer } from '../bodies/BodyViewer';
import { runBody } from '../bodies/commands';
import { TextField } from '../canvas/player/DataFields';
import { IconChip, NOTE } from '../canvas/player/panel-parts';
import { usePieces } from '../canvas/player/usePieces';
import { DefinitionSelect } from '../inspector/DefinitionSelect';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { TextInput } from '../ui/TextInput';
import { endpointsOf, holdersOf, runEndpoint } from './commands';
import { moveEndpoint } from './data-presses';
import { endpointName } from './data-rows';
import type { DatumKey } from './kinds';
import { endpointPlaces } from './places';
import { usePressNote } from './press-note';
import { RemoveDatum } from './RemoveDatum';
import { openData } from './store';

const METHODS = HTTP_METHODS.map((method) => ({ value: method, label: method }));

const text = (v: Json | undefined): string => (typeof v === 'string' ? v : '');

interface EndpointEditorProps {
  box: string;
  id: string;
  locked: boolean;
  onKey: (key: DatumKey) => void;
  onRemoved: () => void;
}

/** One call that a box receives: its route, what it answers, the box where it is and its place in it. */
export function EndpointEditor({ box, id, locked, onKey, onRemoved }: EndpointEditorProps) {
  const texts = inspectorTexts().service;
  const bodyTexts = bodiesPanelTexts();
  const own = dataEditorTexts();
  const field = useId();
  const note = usePressNote(locked);
  const { doc, index, names, definitions } = usePieces();
  const { bodies = {} } = definitions;
  const rows = endpointsOf(index, box);
  const at = rows.findIndex((one) => one.id === id);
  const row = rows[at];
  if (!row) return null;
  const name = endpointName(row);
  const bodyName = typeof row.body === 'string' ? row.body : undefined;
  const body = bodyName !== undefined && Object.hasOwn(bodies, bodyName) ? bodies[bodyName] : undefined;
  const set = (changes: Readonly<Record<string, Json>>): void => void runEndpoint(box, id, { action: 'set', ...changes });
  const rename = (typed: string): void => {
    const to = typed.trim();
    if (to !== '' && to !== id && runEndpoint(box, id, { action: 'rename', to }).changed) onKey({ kind: 'endpoint', box, id: to });
  };
  const move = (to: string): void => {
    const moved = moveEndpoint(doc, { box, id }, to);
    if (moved) onKey(moved);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <fieldset disabled={locked} className="m-0 grid min-w-0 grid-cols-2 gap-x-2 gap-y-2.5 border-0 p-0">
        <div className="col-span-2 grid grid-cols-[112px_minmax(0,1fr)] gap-x-2">
          <Field label={texts.method} htmlFor={`${field}-method`} half>
            <Select id={`${field}-method`} mono value={text(row.method)} options={METHODS} onChange={(method) => set({ method })} />
          </Field>
          <Field label={texts.path} htmlFor={`${field}-path`} half>
            <TextInput id={`${field}-path`} mono mode="blur" keepDraft value={text(row.path)} onCommit={(url) => url.trim() !== '' && set({ url: url.trim() })} />
          </Field>
        </div>
        <Field label={texts.status} htmlFor={`${field}-status`} half>
          <TextInput
            id={`${field}-status`}
            type="number"
            min={100}
            max={599}
            mode="blur"
            keepDraft
            placeholder="200"
            value={typeof row.status === 'number' ? String(row.status) : ''}
            onCommit={(value) => set({ status: value.trim() === '' ? null : Number(value) })}
          />
        </Field>
        <TextField half label={own.id} value={id} onChange={rename} />
        <Field label={own.isIn} htmlFor={`${field}-box`}>
          <Select id={`${field}-box`} value={box} options={holdersOf(doc, index, 'endpoint').map((value) => ({ value, label: names.piece(value) }))} onChange={move} />
        </Field>
        {note !== undefined && <p className={`${NOTE} col-span-2`}>{note}</p>}
        {(Object.keys(bodies).length > 0 || bodyName !== undefined) && (
          <DefinitionSelect
            id={`${field}-body`}
            label={bodyTexts.which}
            names={Object.keys(bodies).map((known) => ({ value: known, label: known }))}
            value={bodyName}
            blank={bodyTexts.none}
            empty={bodyTexts.empty}
            missing={bodyTexts.missing}
            see={bodyTexts.see}
            onSee={() => openData('body')}
            onChange={(next) => void runUi('body_edit', next === undefined ? { action: 'detach', endpoint: `${box}.${id}` } : { action: 'attach', name: next, endpoint: `${box}.${id}` }, { keepSelection: true })}
          />
        )}
      </fieldset>
      {bodyName !== undefined && body && <BodyViewer key={bodyName} body={body} {...(locked ? {} : { onChange: (next: string) => void runBody(bodyName, undefined, { action: 'set', text: next }) })} />}
      {!locked && (
        <RemoveDatum kind="endpoint" name={name} places={() => endpointPlaces(doc, box, id)} about={texts.linesStay} onRemove={() => runEndpoint(box, id, { action: 'delete' }).changed && onRemoved()}>
          <IconChip glyph="up" label={texts.up(name)} disabled={at === 0} onClick={() => runEndpoint(box, id, { action: 'move', at: at - 1 })} />
          <IconChip glyph="down" label={texts.down(name)} disabled={at === rows.length - 1} onClick={() => runEndpoint(box, id, { action: 'move', at: at + 1 })} />
        </RemoveDatum>
      )}
    </div>
  );
}
