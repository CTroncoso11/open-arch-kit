import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { SourceFormat } from '../../api/schemas';
import { formatOf, stripExtension } from '../../spec/codec';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { INPUT } from '../ui/TextInput';
import { convertToNewFile } from './convert';
import { effectiveFormat, FormatToggle } from './FormatToggle';
import { ACCEPTED_EXTENSIONS } from './kinds';
import { errorText } from '../../api/errors';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const AUTO = '';
const EXCALIDRAW = /\.excalidraw(\.json)?$/i;

type ImportSource = SourceFormat | 'excalidraw' | typeof AUTO;

const TEXTS = shellTexts().importDialog;

const SOURCES: readonly { value: ImportSource; label: string; ext: string }[] = [
  { value: AUTO, label: TEXTS.detect, ext: '' },
  { value: 'mermaid', label: 'Mermaid (.mmd)', ext: '.mmd' },
  { value: 'd2', label: 'D2 (.d2)', ext: '.d2' },
  { value: 'structurizr', label: 'Structurizr (.dsl)', ext: '.dsl' },
  { value: 'excalidraw', label: 'Excalidraw (.excalidraw)', ext: '.excalidraw' },
  { value: 'oak', label: 'Oak (.oak)', ext: '.oak' },
  { value: 'json', label: 'JSON (.json)', ext: '.json' },
];

const sourceFile = (name: string, source: ImportSource): string | undefined => {
  const ext = SOURCES.find((s) => s.value === source)?.ext;
  return ext ? `${name || TEXTS.defaultName}${ext}` : undefined;
};

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const format = useUi((s) => s.newFormat);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [source, setSource] = useState<ImportSource>(AUTO);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = (): void => {
    setText('');
    setName('');
    setSource(AUTO);
    setError('');
    onClose();
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    setText(await file.text());
    const excalidraw = EXCALIDRAW.test(file.name);
    setName(excalidraw ? file.name.replace(EXCALIDRAW, '') : stripExtension(file.name));
    setSource(excalidraw ? 'excalidraw' : formatOf(file.name));
  };

  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const base = name.trim();
      await convertToNewFile(text, sourceFile(base, source), base, effectiveFormat(format));
      close();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="impttl" className="w-[520px]">
      <form onSubmit={(e) => void submit(e)} className="grid grid-cols-2 gap-3 px-5 pt-[18px] pb-4">
        <h2 id="impttl" className="col-span-2 text-[15px] font-bold text-navy">
          {TEXTS.title}
        </h2>
        <p className="col-span-2 text-xs leading-normal text-muted">
          {TEXTS.description}
        </p>
        <Field label={TEXTS.file} htmlFor="impfile">
          <input
            id="impfile"
            type="file"
            accept={`${ACCEPTED_EXTENSIONS},.excalidraw`}
            onChange={(e) => void pick(e)}
            className="text-xs text-muted file:mr-2 file:cursor-pointer file:rounded file:border file:border-line file:bg-white file:px-2.5 file:py-1 file:text-xs file:text-blue hover:file:bg-soft"
          />
        </Field>
        <Field label={TEXTS.text} htmlFor="imptext">
          <textarea
            id="imptext"
            required
            spellCheck={false}
            rows={9}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={TEXTS.placeholder}
            className={`${INPUT} resize-y font-mono text-xs leading-5`}
          />
        </Field>
        <Field label={TEXTS.sourceFormat} htmlFor="impsrc" half>
          <Select id="impsrc" value={source} options={SOURCES} onChange={(v) => setSource(SOURCES.find((s) => s.value === v)?.value ?? AUTO)} />
        </Field>
        <Field label={TEXTS.newName} htmlFor="impname" half>
          <input id="impname" required autoComplete="off" placeholder={TEXTS.defaultName} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </Field>
        <FormatToggle value={format} onChange={useUi.getState().setNewFormat} />
        <p role="alert" className="col-span-2 min-h-4 text-xs whitespace-pre-wrap text-risk">
          {error}
        </p>
        <div className="col-span-2 flex justify-end gap-2">
          <Button onClick={close}>{shellTexts().common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={busy || !text.trim() || !name.trim()}>
            {busy ? TEXTS.busy : TEXTS.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
