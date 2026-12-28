import { useState, type FormEvent } from 'react';
import { SERVICE_IDS, SERVICES, type ServiceId } from '../../assist/services';
import { errorText } from '../../api/errors';
import { connectionOf, isReady, useAssist } from '../../store/assist';
import { isCollabMode, useMode } from '../../sync/mode';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { CAPTION, Field } from '../ui/Field';
import { IconButton } from '../ui/IconButton';
import { INPUT } from '../ui/TextInput';
import { Line, Mark } from './marks';
import { Tiles } from './Tiles';
import { collabTexts } from '../../../../src/i18n/collab.ts';

type Test = 'idle' | 'busy' | 'ok' | { error: string };

function TestResult({ test }: { test: Test }) {
  const t = collabTexts().assistSettings;
  const failed = typeof test === 'object';
  return (
    <div role="status" className="w-full empty:hidden">
      {test !== 'idle' && (
        <p className={`flex animate-fade items-start gap-2 rounded-md px-3 py-2 text-xs leading-normal ${failed ? 'bg-risk-soft text-risk' : 'bg-soft text-ink'}`}>
          {test === 'busy' ? (
            <span aria-hidden className="m-1 size-2 flex-none animate-pulse rounded-full bg-brand" />
          ) : (
            <Line name={failed ? 'alert' : 'check'} className={`size-4 ${failed ? '' : 'text-ok'}`} />
          )}
          <span className="min-w-0 break-words">{failed ? test.error : test === 'busy' ? t.testing : t.testOk}</span>
        </p>
      )}
    </div>
  );
}

/** Which model answers inside the editor. It edits a draft: nothing is kept, and no key is stored, until it is saved. */
export function ProviderForm({ onDone }: { onDone: () => void }) {
  const t = collabTexts().assistSettings;
  const saved = useAssist((s) => s.settings);
  const savedKeys = useAssist((s) => s.keys);
  const mode = useMode((s) => s.mode);
  const direct = isCollabMode(mode);
  const [draft, setDraft] = useState(saved);
  const [keys, setKeys] = useState(savedKeys);
  const [visible, setVisible] = useState(false);
  const [test, setTest] = useState<Test>('idle');
  const id = draft.service;
  const service = SERVICES[id];
  const own = id === 'other';
  const connection = connectionOf(draft, keys);
  const ready = isReady(draft, keys);
  const model = draft.models[id] ?? service.models[0] ?? '';

  const change = (apply: () => void): void => {
    apply();
    setTest('idle');
  };
  const pick = (next: ServiceId): void => {
    setVisible(false);
    change(() => setDraft({ ...draft, service: next }));
  };
  const setModel = (next: string): void => change(() => setDraft({ ...draft, models: { ...draft.models, [id]: next } }));
  const save = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    useAssist.getState().connect(draft, keys);
    onDone();
  };
  const check = async (): Promise<void> => {
    setTest('busy');
    let result: Test = 'ok';
    try {
      await (await import('../../assist/transport')).testConnection(connection);
    } catch (err) {
      result = { error: errorText(err) };
    }
    setTest((now) => (now === 'busy' ? result : now));
  };

  return (
    <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
        <fieldset>
          <legend className={`${CAPTION} mb-1.5`}>{t.provider}</legend>
          <Tiles
            name="oak-assist-service"
            value={id}
            onPick={pick}
            options={SERVICE_IDS.map((s) => ({
              id: s,
              label: SERVICES[s].label || t.other,
              mark: <Mark id={s} />,
              extra: keys[s]?.trim() && (
                <span title={t.hasKey} className="absolute top-1.5 right-1.5 text-ok">
                  <Line name="check" className="size-3.5" />
                  <span className="sr-only">, {t.hasKey}</span>
                </span>
              ),
            }))}
          />
        </fieldset>
        {own && (
          <Field label={t.baseUrl} htmlFor="oak-assist-base">
            <input
              id="oak-assist-base"
              type="url"
              required
              className={`${INPUT} font-mono text-xs`}
              spellCheck={false}
              autoComplete="off"
              value={draft.baseUrl}
              placeholder={mode === 'cloud' ? 'https://example.com/v1' : 'http://127.0.0.1:11434/v1'}
              onChange={(e) => change(() => setDraft({ ...draft, baseUrl: e.target.value }))}
            />
            <p className="text-[11px] text-muted">{mode === 'cloud' ? t.otherCloud : t.otherLocal}</p>
          </Field>
        )}
        <Field label={t.apiKey} htmlFor="oak-assist-key">
          <div className="flex items-center gap-1.5">
            <input
              id="oak-assist-key"
              type={visible ? 'text' : 'password'}
              data-autofocus={own ? undefined : ''}
              className={`${INPUT} flex-1 font-mono text-xs`}
              spellCheck={false}
              autoComplete="off"
              value={keys[id] ?? ''}
              placeholder={own ? t.optionalKey : service.keyExample}
              onChange={(e) => change(() => setKeys({ ...keys, [id]: e.target.value }))}
            />
            <IconButton label={visible ? t.hideKey : t.showKey} className="h-8 min-w-8" onClick={() => setVisible(!visible)}>
              <Line name={visible ? 'eyeOff' : 'eye'} />
            </IconButton>
          </div>
          {service.keyUrl && (
            <p className="text-[11px] text-muted">
              {t.noKey}{' '}
              <a href={service.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded font-bold text-brand-dark underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:py-2">
                {t.getKey(service.label)}
                <Line name="external" className="size-3" />
              </a>
            </p>
          )}
        </Field>
        <Field label={t.model} htmlFor="oak-assist-model">
          <input id="oak-assist-model" required className={`${INPUT} font-mono text-xs`} spellCheck={false} autoComplete="off" value={model} placeholder={t.modelExample} onChange={(e) => setModel(e.target.value)} />
          {service.models.length > 0 && (
            <div role="group" aria-label={t.suggested} className="mt-0.5 flex flex-wrap gap-1.5">
              {service.models.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={m === model}
                  onClick={() => setModel(m)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] leading-4 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:px-3.5 ${m === model ? 'border-action bg-soft text-navy' : 'border-line text-blue hover:border-steel hover:bg-soft'}`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
        </Field>
        <div className="flex flex-col gap-1">
          <Checkbox label={t.remember} checked={draft.remember} onChange={(remember) => setDraft({ ...draft, remember })} className="self-start text-ink pointer-coarse:min-h-11" />
          <p className="max-w-[60ch] text-[11px] leading-normal text-muted">{direct ? t.keyNoteDirect : t.keyNote}</p>
        </div>
      </div>
      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
        <TestResult test={test} />
        {direct && (
          <Button className="h-8 px-3.5" disabled={!ready || test === 'busy'} onClick={() => void check()}>
            {t.test}
          </Button>
        )}
        <span className="flex-1" />
        <Button type="submit" variant="primary" className="h-8 px-4">
          {t.save}
        </Button>
      </footer>
    </form>
  );
}
