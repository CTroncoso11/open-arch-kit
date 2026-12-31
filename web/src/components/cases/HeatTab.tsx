import { useId, useMemo, useState } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { heatAt } from 'oak-format/engine/model/data/heat.js';
import { heatProblems } from 'oak-format/engine/model/data/heat-rules.js';
import type { Dataset, Heat } from 'oak-format/engine/model/data/types.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { runUi } from '../../commands/run';
import { useUi } from '../../store/ui';
import { NameField } from '../canvas/player/field-parts';
import { NOTE, WIDE } from '../canvas/player/panel-parts';
import { usePlayer } from '../canvas/player/store';
import { usePieces } from '../canvas/player/usePieces';
import { openData } from '../data/store';
import { Chip } from '../ui/Chip';
import { Field } from '../ui/Field';
import { Glyph } from '../ui/Glyph';
import { Select } from '../ui/Select';
import { TextInput } from '../ui/TextInput';
import { guessHeat } from './heat-guess';

/** Filled fields with their names in plain letters. */
const FIELDS =
  'm-0 grid min-w-0 grid-cols-2 gap-x-2 gap-y-3 border-0 p-0 [&_:is(input,select)]:h-10 [&_:is(input,select)]:rounded-[13px]! [&_:is(input,select)]:border-transparent! [&_:is(input,select)]:bg-ink/6! [&_:is(input,select)]:px-3! [&_:is(input,select):focus]:border-ember! pointer-coarse:[&_:is(input,select)]:h-11 [&_label]:text-[13px]! [&_label]:font-normal! [&_label]:tracking-normal! [&_label]:normal-case!';

const isHeat = (v: unknown): v is Heat => heatProblems(v).length === 0;
const change = (args: Readonly<Record<string, Json>>): boolean => runUi('heat_set', args, { keepSelection: true }).changed;

/** The highest number of all the moments, which is the darkest colour while nobody says another. */
function highestOf(set: Dataset, { max: _max, ...heat }: Heat): number {
  const { moments } = heatAt(set, heat);
  return Math.max(0, ...(moments.length > 0 ? moments : [undefined]).map((moment) => heatAt(set, heat, moment).max));
}

/** The boxes painted by a column of a data table. */
export function HeatTab({ doc, locked }: { doc: JsonObject; locked: boolean }) {
  const t = casesPanelTexts().heat;
  const id = useId();
  const { index, names, definitions } = usePieces();
  const [bare, setBare] = useState<string>();
  const datasets = definitions.datasets ?? {};
  const heat = useMemo(() => (isHeat(doc.heat) ? doc.heat : undefined), [doc.heat]);
  const set = heat && Object.hasOwn(datasets, heat.data) ? datasets[heat.data] : undefined;
  const boxes = useMemo(() => index.ids.filter((name) => index.piece(name)?.role === 'node' && !index.piece(name)?.path.includes('endpoints')).map((name) => ({ id: name, title: names.piece(name) })), [index, names]);
  const labelOf = (name: string): string => datasets[name]?.title ?? name;
  const result = useMemo(() => (set && heat ? heatAt(set, heat) : undefined), [set, heat]);
  const painted = result ? boxes.filter((box) => result.values.has(box.id) || result.values.has(box.title)).length : 0;
  const highest = useMemo(() => (set && heat ? highestOf(set, heat) : 0), [set, heat]);

  const choose = (data: string): void => {
    const next = Object.hasOwn(datasets, data) ? datasets[data] : undefined;
    const found = next && guessHeat(data, next, new Set(boxes.flatMap((box) => [box.id, box.title])));
    setBare(next && !found ? data : undefined);
    if (found) change({ ...found, ...(heat?.time !== undefined && found.time === undefined ? { time: null } : {}), ...(heat?.max === undefined ? {} : { max: null }) });
  };
  const setMax = (text: string): void => {
    const max = Number(text);
    if (text.trim() === '') change({ max: null });
    else if (Number.isFinite(max) && max > 0) change({ max });
    else useUi.getState().notify(t.badMax, 'bad');
  };

  if (Object.keys(datasets).length === 0 && !heat)
    return (
      <div className="flex flex-col gap-3 px-3.5">
        <p className={NOTE}>{t.hint}</p>
        <p className={NOTE}>{t.noTables}</p>
        <Chip on glyph="table" onClick={() => openData('table')} className={WIDE}>
          {t.openData}
        </Chip>
      </div>
    );
  return (
    <div className="flex flex-col gap-3 px-3.5">
      <p className={NOTE}>{t.hint}</p>
      <fieldset disabled={locked} className={FIELDS}>
        {heat ? (
          <NameField label={t.data} value={heat.data} names={Object.keys(datasets)} labelOf={labelOf} onChange={choose} />
        ) : (
          <Field label={t.data} htmlFor={`${id}-data`}>
            <Select id={`${id}-data`} value="" blank={t.pick} options={Object.keys(datasets).map((name) => ({ value: name, label: labelOf(name) }))} onChange={choose} />
          </Field>
        )}
        {heat && set && (
          <>
            <NameField label={t.metric} value={heat.metric} names={set.columns.filter(({ type }) => type === 'number').map(({ name }) => name)} onChange={(metric) => change({ metric })} />
            <NameField label={t.on} value={heat.on} names={set.columns.map(({ name }) => name)} onChange={(on) => change({ on })} />
            <Field label={t.time} htmlFor={`${id}-time`}>
              <Select
                id={`${id}-time`}
                value={heat.time ?? ''}
                blank={t.noTime}
                options={set.columns.filter(({ name }) => name !== heat.on && name !== heat.metric).map(({ name }) => ({ value: name, label: name }))}
                onChange={(time) => change({ time: time === '' ? null : time })}
              />
            </Field>
            <Field label={t.max} htmlFor={`${id}-max`}>
              <TextInput id={`${id}-max`} type="number" inputMode="decimal" step="any" mode="blur" placeholder={highest.toLocaleString(uiLang(), { useGrouping: false })} value={heat.max === undefined ? '' : String(heat.max)} onCommit={setMax} />
            </Field>
          </>
        )}
      </fieldset>
      {bare !== undefined && (
        <p role="alert" className="m-0 flex items-start gap-1.5 text-[13px] leading-[1.45] text-risk">
          <Glyph name="notice" className="mt-px size-4 flex-none" />
          {t.noNumbers(labelOf(bare))}
        </p>
      )}
      {heat && result && (
        <p role="status" className={`m-0 flex items-start gap-1.5 text-[13px] leading-[1.45] ${painted === 0 ? 'text-risk' : 'text-ink'}`}>
          <Glyph name={painted === 0 ? 'notice' : 'check'} className="mt-px size-4 flex-none" />
          <span>
            {painted === 0 ? t.coversNone : t.covers(painted, boxes.length)}
            {painted > 0 && result.moment !== undefined && ` ${t.still(heat.time ?? '', String(result.moment))}`}
          </span>
        </p>
      )}
      {heat && (result?.moments.length ?? 0) > 1 && (
        <Chip on glyph="play" onClick={() => usePlayer.getState().tryOut()} className={WIDE}>
          {t.watch}
        </Chip>
      )}
      {doc.heat !== undefined && !locked && (
        <Chip glyph="remove" onClick={() => change({ off: true })} className={WIDE}>
          {t.off}
        </Chip>
      )}
    </div>
  );
}
