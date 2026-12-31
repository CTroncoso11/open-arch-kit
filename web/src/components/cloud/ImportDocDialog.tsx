import { useState, type FormEvent } from 'react';
import type { NewDoc } from '../../api/cloud';
import { codecFor, formatOf, isEditableFormat, stripExtension } from '../../spec/codec';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { FileInput } from '../ui/FileInput';
import { FormEnd } from '../ui/FormEnd';
import { INPUT } from '../ui/TextInput';
import { errorText } from '../../api/errors';
import { createDoc, freeTitle } from './state';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';

/** A .json or .oak file read in the browser, ready to become a document. */
async function readDocFile(file: File): Promise<Omit<NewDoc, 'title'>> {
  const format = formatOf(file.name);
  if (!isEditableFormat(format)) throw new Error(collabTexts().importDoc.onlyJsonOak);
  const content = codecFor(file.name).parse(await file.text());
  if (!content) throw new Error(collabTexts().importDoc.invalid(file.name));
  return { format, content };
}

export function ImportDocDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [picked, setPicked] = useState<Omit<NewDoc, 'title'> | undefined>(undefined);
  const [title, setTitle] = useState('');
  const { busy, error, setError, run } = useAction();
  const t = collabTexts().importDoc;
  const common = collabTexts().common;

  const close = (): void => {
    setPicked(undefined);
    setTitle('');
    setError('');
    onClose();
  };

  const pick = async (file: File): Promise<void> => {
    setError('');
    setPicked(undefined);
    try {
      const read = await readDocFile(file);
      setPicked(read);
      const named = read.content.title;
      setTitle(typeof named === 'string' && named.trim() ? named : stripExtension(file.name));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (!picked) return;
    void run(async () => {
      await createDoc({ ...picked, title: await freeTitle(title.trim()) });
      close();
    });
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="impdocttl" className="w-[min(460px,calc(100vw-24px))]">
      <form onSubmit={submit} className="grid grid-cols-2 gap-3 px-5 pt-[18px] pb-4">
        <h2 id="impdocttl" className="col-span-2 text-[15px] font-bold text-navy">
          {t.title}
        </h2>
        <p className="col-span-2 text-xs leading-normal text-muted">{t.help}</p>
        <Field label={t.file} htmlFor="impdocfile">
          <FileInput id="impdocfile" accept=".json,.oak" onFile={(file) => void pick(file)} />
        </Field>
        <Field label={t.docTitle} htmlFor="impdoctitle">
          <input id="impdoctitle" required autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} />
        </Field>
        <FormEnd error={error} cancel={common.cancel} onCancel={close} submit={busy ? t.importing : t.submit} disabled={busy || !picked || !title.trim()} />
      </form>
    </Dialog>
  );
}
