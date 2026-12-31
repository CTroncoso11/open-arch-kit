import { useEffect, useId, useRef, useState } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import { dataEditorTexts } from '../../../../src/i18n/data-editor.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { sameJson } from '../../../../src/model/list-pairs.ts';
import { BODY_FORMATS, type Body, type BodyFormat } from 'oak-format/engine/model/data/types.js';
import { offerUndo } from '../../commands/offer-undo';
import { docPlace } from '../../store/doc';
import { useUi } from '../../store/ui';
import { TextField } from '../canvas/player/DataFields';
import { removeDefined, whyDefinedStays } from '../data/commands';
import { RemoveDatum } from '../data/RemoveDatum';
import { lookNameFrom, type StyleLevel } from '../styles/look';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { BodyViewer } from './BodyViewer';
import { backTo, formatOp, goesFlat } from './change-format';
import { runBody } from './commands';
import { bodyKey, moveDraft } from './drafts';

const FORMATS = BODY_FORMATS.map((value) => ({ value, label: value.toUpperCase() }));
/** Changes the format. While the editor is open, the first format brings its text back if nobody wrote since. */
function useFormat({ name, body, level }: Pick<BodyDetailProps, 'name' | 'body' | 'level'>): (format: BodyFormat) => void {
  /** `left` is what the last change of format made of the first one. */
  const kept = useRef<{ first: Body; left: Body | undefined }>(undefined);
  useEffect(() => {
    if (kept.current) kept.current.left ??= body;
  }, [body]);
  return (format) => {
    const first = kept.current && sameJson(kept.current.left, body) ? kept.current.first : body;
    const isBack = first !== body && first.format === format;
    const isFlat = !isBack && goesFlat(body, format);
    if (!runBody(name, level, isBack ? backTo(first) : formatOp(body, format))) return;
    kept.current = isBack ? undefined : { first, left: undefined };
    if (isFlat) offerUndo(bodiesPanelTexts().wentFlat(name, format.toUpperCase()));
  };
}

interface BodyDetailProps {
  name: string;
  body: Body;
  /** All the bodies that the page sees, to compare with another one. */
  bodies: Readonly<Record<string, Body>>;
  level: StyleLevel;
  /** Where it is in use now. */
  places: () => readonly string[];
  locked: boolean;
  onRename: (name: string) => void;
  onRemoved: () => void;
}

/** One body: its name, its format, what it says and what changes against another one. */
export function BodyDetail({ name, body, bodies, level, places, locked, onRename, onRemoved }: BodyDetailProps) {
  const texts = bodiesPanelTexts();
  const id = useId();
  const [against, setAgainst] = useState('');
  const setFormat = useFormat({ name, body, level });
  const others = Object.keys(bodies).filter((other) => other !== name);
  const compared = others.includes(against) ? bodies[against] : undefined;
  const rename = (typed: string): void => {
    const to = lookNameFrom(typed);
    if (to === undefined) return useUi.getState().notify(inspectorTexts().styles.badName, 'bad');
    if (to === name || !runBody(name, level, { action: 'rename', to })) return;
    moveDraft(bodyKey(docPlace(), name, level), bodyKey(docPlace(), to, level));
    onRename(to);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <fieldset disabled={locked} className="m-0 grid min-w-0 grid-cols-2 gap-x-2 gap-y-2.5 border-0 p-0">
        <TextField half label={dataEditorTexts().name} value={name} onChange={rename} />
        <Field label={texts.format} htmlFor={`${id}-format`} half>
          <Select
            id={`${id}-format`}
            value={body.format}
            options={FORMATS}
            onChange={(value) => {
              const format = BODY_FORMATS.find((known) => known === value);
              if (format !== undefined) setFormat(format);
            }}
          />
        </Field>
      </fieldset>
      {others.length > 0 && (
        <Field label={texts.compare} htmlFor={`${id}-compare`}>
          <Select id={`${id}-compare`} value={against} blank={texts.noCompare} options={others.map((value) => ({ value, label: value }))} onChange={setAgainst} />
        </Field>
      )}
      <BodyViewer body={body} name={name} level={level} {...(compared ? { compareWith: compared } : {})} {...(locked ? {} : { onChange: (text: string) => runBody(name, level, { action: 'set', text }) })} />
      {!locked && <RemoveDatum kind="body" name={name} places={places} stays={() => whyDefinedStays('body_edit', name, level)} onRemove={(force) => removeDefined('body_edit', name, level, force) && onRemoved()} />}
    </div>
  );
}
