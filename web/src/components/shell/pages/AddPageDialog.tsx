import { useState, type FormEvent } from 'react';
import { api } from '../../../api/client';
import type { DiagramType } from '../../../api/schemas';
import { pagesOf } from 'oak-format/engine/model/pages.js';
import { runUi } from '../../../commands/run';
import { currentFileDoc, useDoc, watchPlace } from '../../../store/doc';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field } from '../../ui/Field';
import { INPUT } from '../../ui/TextInput';
import { KindPicker } from '../KindPicker';
import { asPages } from '../../../../../src/model/one-page.ts';
import { errorText } from '../../../api/errors';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

/** New page from the starter of a diagram type (the same one «Nuevo» writes), as one undo step. */
export function AddPageDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<DiagramType>('flow');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const count = (() => {
    const doc = currentFileDoc();
    return doc ? pagesOf(asPages(doc)).length : 0;
  })();
  const t = shellTexts().pages;
  const fallback = t.fallbackName(count + 1);

  const close = (): void => {
    setName('');
    setError('');
    onClose();
  };

  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const isStillHere = watchPlace();
      const diagram = await api.starter(type);
      if (!isStillHere()) return close();
      const { changed, result } = runUi('page_add', { name: name.trim() || fallback, diagram });
      const id = result?.touched[0];
      if (changed && id) useDoc.getState().setPage(id);
      close();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="pagettl" className="w-[460px]">
      <form onSubmit={(e) => void submit(e)} className="grid grid-cols-2 gap-3 px-5 pt-[18px] pb-4">
        <h2 id="pagettl" className="col-span-2 text-[15px] font-bold text-navy">
          {t.newTitle}
        </h2>
        <Field label={t.name} htmlFor="pagename">
          <input id="pagename" autoFocus autoComplete="off" placeholder={fallback} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </Field>
        <KindPicker id="pagetype" value={type} onChange={setType} />
        <p role="alert" className="col-span-2 min-h-4 text-xs text-risk">
          {error}
        </p>
        <div className="col-span-2 flex justify-end gap-2">
          <Button onClick={close}>{shellTexts().common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? t.adding : t.add}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
