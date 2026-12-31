import { useState } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { runUi } from '../../../commands/run';
import { objects, str, strings } from '../../../spec/parts/common';
import { MARKER_COLOR, type MarkerPatch } from '../../../spec/parts/gantt';
import { ISO } from '../../../spec/parts/gantt-dates';
import { objectAt } from 'oak-format/engine/model/path.js';
import { Button } from '../../ui/Button';
import { asShapeColor, ColorSwatches } from '../../ui/ColorSwatches';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { TextInput } from '../../ui/TextInput';
import { Glyph } from '../../ui/Glyph';
import { Section } from '../InspectorParts';
import type { PartExtraProps } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';
import { DELETE } from './classes';

const texts = inspectorTexts();

const EMPTY = 'text-xs leading-[1.55] text-muted';

function editMarker(path: string, patch: MarkerPatch, typing: boolean): boolean {
  if (patch.date !== undefined && !ISO.test(patch.date)) return false;
  const args = {
    action: 'marker' as const,
    op: 'update' as const,
    marker: path,
    ...(patch.date !== undefined ? { date: patch.date } : {}),
    ...(patch.label !== undefined ? { label: patch.label } : {}),
    ...('color' in patch ? { color: patch.color ?? null } : {}),
  };
  return runUi('gantt_edit', args, { mode: typing ? 'coalesce' : 'push' }).changed;
}

function removePart(path: string): boolean {
  return runUi('gantt_edit', { action: 'marker', op: 'remove', marker: path }).changed;
}

interface MarkerProps {
  marker: JsonObject;
  path: string;
}

function MarkerColor({ marker, path, small = false }: MarkerProps & { small?: boolean }) {
  return <ColorSwatches small={small} value={asShapeColor(marker.color)} fallback={MARKER_COLOR} onChange={(color) => editMarker(path, { color }, false)} />;
}

function MarkerRow({ marker, path, n }: MarkerProps & { n: number }) {
  const label = str(marker.label);
  return (
    <li className="flex flex-col gap-1.5 rounded border border-line p-1.5">
      <div className="flex items-center gap-1">
        <TextInput type="date" aria-label={texts.gantt.markerDate(n)} value={str(marker.date)} onCommit={(date) => editMarker(path, { date }, true)} className="w-[8.5rem]! flex-none" />
        <TextInput aria-label={texts.gantt.markerLabel(n)} value={label} onCommit={(x) => editMarker(path, { label: x }, true)} />
        <IconButton label={texts.gantt.removeMarker(label || String(n))} variant="ghost" className={DELETE} onClick={() => removePart(path)}>
          <Glyph name="remove" className="size-4" />
        </IconButton>
      </div>
      <MarkerColor marker={marker} path={path} small />
    </li>
  );
}

function MarkerList({ doc }: { doc: JsonObject }) {
  const markers = objects(doc.markers);
  return (
    <Section id="ganttMarkers" title={texts.gantt.markers}>
      {markers.length === 0 ? (
        <p className={EMPTY}>{texts.gantt.markersEmpty}</p>
      ) : (
        <ul aria-label={texts.gantt.markers} className="flex flex-col gap-1.5">
          {markers.map((m, i) => (
            <MarkerRow key={i} marker={m} path={`markers.${i}`} n={i + 1} />
          ))}
        </ul>
      )}
      <div className="pt-2">
        <Button onClick={() => runUi('gantt_edit', { action: 'marker', op: 'add' })}>{texts.gantt.addMarker}</Button>
      </div>
    </Section>
  );
}

function HolidayList({ doc }: { doc: JsonObject }) {
  const [draft, setDraft] = useState('');
  const days = strings(doc.holidays);
  const add = (): void => {
    runUi('gantt_edit', { action: 'holiday', op: 'add', day: draft });
    setDraft('');
  };
  return (
    <Section id="ganttHolidays" title={texts.gantt.holidays}>
      <div className="flex items-center gap-1.5">
        <TextInput type="date" aria-label={texts.gantt.newHoliday} value={draft} onCommit={setDraft} />
        <Button onClick={add} disabled={!ISO.test(draft)}>
          {texts.gantt.add}
        </Button>
      </div>
      {days.length === 0 ? (
        <p className={`${EMPTY} pt-2`}>{texts.gantt.holidaysEmpty}</p>
      ) : (
        <ul aria-label={texts.gantt.holidays} className="flex flex-wrap gap-1.5 pt-2">
          {days.map((day) => (
            <li key={day} className="inline-flex items-center gap-0.5 rounded-full border border-line bg-soft py-px pr-0.5 pl-2.5 font-mono text-[11.5px] text-ink">
              {day}
              <IconButton label={texts.gantt.removeHoliday(day)} variant="ghost" className={`${DELETE} rounded-full`} onClick={() => runUi('gantt_edit', { action: 'holiday', op: 'remove', day })}>
                <Glyph name="remove" className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function BaselineSection({ doc }: { doc: JsonObject }) {
  const saved = doc.baseline !== undefined;
  const save = (): void => {
    runUi('gantt_edit', { action: 'baseline', op: 'save' });
  };
  return (
    <Section id="ganttBaseline" title={texts.gantt.baseline}>
      <p className={EMPTY}>
        {saved ? texts.gantt.baselineSaved : texts.gantt.baselineEmpty}
      </p>
      <div className="flex gap-1.5 pt-2">
        <Button onClick={save}>{texts.gantt.saveBaseline}</Button>
        {saved && <Button onClick={() => runUi('gantt_edit', { action: 'baseline', op: 'clear' })}>{texts.gantt.clearBaseline}</Button>}
      </div>
    </Section>
  );
}

/** Plan-wide lists of the Gantt root: holidays, date markers and the baseline. */
export function GanttRootExtra({ doc }: PartExtraProps) {
  return (
    <>
      <HolidayList doc={doc} />
      <MarkerList doc={doc} />
      <BaselineSection doc={doc} />
    </>
  );
}

/** Inspector body of a selected date marker (its line on the canvas). */
export function MarkerExtra({ doc, path }: PartExtraProps) {
  const marker = objectAt(doc, path);
  if (!marker) return null;
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 px-3.5">
      <Field label={texts.gantt.date} htmlFor="f-date" half>
        <TextInput id="f-date" type="date" value={str(marker.date)} onCommit={(date) => editMarker(path, { date }, true)} />
      </Field>
      <Field label={texts.field.label} htmlFor="f-label" half>
        <TextInput id="f-label" value={str(marker.label)} onCommit={(label) => editMarker(path, { label }, true)} />
      </Field>
      <Field label={texts.common.color} htmlFor="f-color">
        <MarkerColor marker={marker} path={path} />
      </Field>
    </div>
  );
}
