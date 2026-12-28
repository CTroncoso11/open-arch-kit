import { useMemo } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { dataIn, type CaseDatum, type DatumChange } from 'oak-format/engine/model/data/case-data.js';
import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import type { DataPlace } from 'oak-format/engine/model/data/scenario-rules.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { useParsedDoc } from '../../store/doc';
import { TALL, TextField, readCell, writtenCell } from '../canvas/player/DataFields';
import { animateIn, useEditedPlace } from '../canvas/player/edited-case';
import { NOTE } from '../canvas/player/panel-parts';
import { animateOf } from '../canvas/player/step-elements';
import { useNamedPieces } from '../data/data-rows';
import type { DatumKey } from '../data/kinds';
import { valuePlaces } from '../data/places';
import { usePressNote } from '../data/press-note';
import { RemoveDatum } from '../data/RemoveDatum';
import { Chip } from '../ui/Chip';
import { Field } from '../ui/Field';
import { Select, type SelectOption } from '../ui/Select';
import { openCase, placeDatum, renameDatum, setData } from './case-edit';
import { changeAt, changeTo } from './data-change';

const NO_DOC: JsonObject = {};
const FIELD = 'rounded-[13px]! px-3!';

const NOWHERE = '';
const PACKET = 'packet';
const ON = 'on:';
const placeKey = (place: DataPlace | undefined): string => (place === undefined ? NOWHERE : place.on === undefined ? PACKET : `${ON}${place.on}`);
const placeFrom = (key: string): DataPlace | undefined => (key === NOWHERE ? undefined : key === PACKET ? { travels: true } : { on: key.slice(ON.length) });

interface DatumProps {
  caseId: string;
  datum: CaseDatum;
}

function PlaceField({ caseId, datum: { name, place }, data }: DatumProps & { data: readonly CaseDatum[] }) {
  const t = casesPanelTexts().cases;
  const field = `${caseId}-${name}-place`;
  const { index, names } = useNamedPieces();
  const boxes = index.ids.filter((box) => index.piece(box)?.role === 'node' || box === place?.on);
  const nameOf = (box: string): string => (index.piece(box)?.path.includes('endpoints') ? `${names.piece(boxOfRow(box))}: ${names.piece(box)}` : names.piece(box));
  // What the place names can be gone from the drawing.
  const known = place?.on === undefined || boxes.includes(place.on) ? boxes : [place.on, ...boxes];
  const options: SelectOption[] = [{ value: NOWHERE, label: t.placeNone }, { value: PACKET, label: t.placePacket }, ...known.map((box) => ({ value: `${ON}${box}`, label: nameOf(box) }))];
  return (
    <Field label={t.place} htmlFor={field} half>
      <Select id={field} value={placeKey(place)} options={options} onChange={(key) => placeDatum(caseId, data, name, placeFrom(key))} className={`${TALL} ${FIELD}`} />
    </Field>
  );
}

const NEVER = 'never';

/** The step where it changes, and what it is from then on. */
function ChangeFields({ caseId, datum, steps, change, at }: DatumProps & { steps: readonly AnimateStep[]; change: DatumChange | undefined; at: number }) {
  const t = casesPanelTexts().cases;
  const field = `${caseId}-${datum.name}-change-${at}`;
  return (
    <>
      <Field label={t.change} htmlFor={field} half>
        <Select
          id={field}
          value={change ? String(change.step) : NEVER}
          options={[{ value: NEVER, label: t.never }, ...steps.map((_, i) => ({ value: String(i), label: t.step(i + 1) }))]}
          onChange={(key) => changeAt(caseId, steps, datum, change, key === NEVER ? undefined : Number(key))}
          className={`${TALL} ${FIELD}`}
        />
      </Field>
      {change && <TextField half label={t.becomes} value={writtenCell(change.to)} onChange={(text) => changeTo(caseId, change, readCell(text))} className={FIELD} />}
    </>
  );
}

export interface ValueEditorProps {
  caseId: string;
  name: string;
  locked: boolean;
  /** It has another name now. */
  onKey: (key: DatumKey) => void;
  onRemoved: () => void;
}

/** A value of a case, whether the case is open or not: its name, what it starts at, where it is seen and when it changes. */
export function ValueEditor({ caseId, name, locked, onKey, onRemoved }: ValueEditorProps) {
  const t = casesPanelTexts().cases;
  const doc = useParsedDoc() ?? NO_DOC;
  const data = useMemo(() => dataIn(doc, caseId), [doc, caseId]);
  const steps = useMemo(() => animateOf(animateIn(doc, { kind: 'case', id: caseId })).steps ?? [], [doc, caseId]);
  const place = useEditedPlace();
  const pressNote = usePressNote(locked);
  const datum = data.find((one) => one.name === name);
  if (!datum) return null;
  const { value, changes, isPrivate } = datum;
  const entries = data.map((one) => [one.name, one.value] as const);
  const rename = (text: string): void => {
    const to = text.trim();
    if (to !== '' && to !== name && renameDatum(caseId, name, to)) onKey({ kind: 'value', caseId, name: to });
  };
  const note = isPrivate ? t.hidden : pressNote;
  const isInside = place?.kind === 'case' && place.id === caseId;
  const foot = isInside ? (
    note !== undefined && <p className={`${NOTE} min-w-0 flex-1`}>{note}</p>
  ) : (
    <Chip glyph="right" onClick={() => openCase(caseId)}>
      {t.openCase}
    </Chip>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <fieldset disabled={locked} className="m-0 grid min-w-0 grid-cols-2 gap-x-2 gap-y-2.5 border-0 p-0">
        <TextField half label={t.name} value={name} onChange={rename} className={FIELD} />
        <TextField half label={t.startsAt} value={writtenCell(value)} onChange={(text) => setData(caseId, entries.map(([other, cell]) => [other, other === name ? readCell(text) : cell]))} className={FIELD} />
        <PlaceField caseId={caseId} datum={datum} data={data} />
        {(changes.length > 0 ? changes : [undefined]).map((change, i) => (
          <ChangeFields key={i} caseId={caseId} datum={datum} steps={steps} change={change} at={i} />
        ))}
      </fieldset>
      {locked ? (
        <div className="flex">{foot}</div>
      ) : (
        <RemoveDatum key={name} kind="value" name={name} places={() => valuePlaces(doc, caseId, datum)} onRemove={() => setData(caseId, entries.filter(([other]) => other !== name)) && onRemoved()}>
          {foot}
        </RemoveDatum>
      )}
      {!isInside && note !== undefined && <p className={NOTE}>{note}</p>}
    </div>
  );
}
