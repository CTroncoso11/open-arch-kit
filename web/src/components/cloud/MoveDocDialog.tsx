import { useState, type FormEvent } from 'react';
import type { CloudDoc } from '../../api/cloud';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { moveDoc, useCloud } from './state';
import { LIST } from './listStyles';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const OUT = '';

/** «Mover a espacio…»: into one of the user's teams, or back to the owner's own diagrams. */
function MovePanel({ doc, onClose }: { doc: CloudDoc; onClose: () => void }) {
  const teams = useCloud((s) => s.teams);
  const here = doc.team?.id ?? OUT;
  const [target, setTarget] = useState(here);
  const { busy, error, run } = useAction();
  const t = collabTexts().move;
  const common = collabTexts().common;
  const destinations = [{ id: OUT, name: doc.role === 'owner' ? common.myDiagrams : t.noSpace }, ...teams.map((t) => ({ id: t.id, name: t.name }))];

  const move = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (busy || target === here) return;
    void run(async () => {
      await moveDoc(doc, target === OUT ? null : target);
      onClose();
    });
  };

  return (
    <form onSubmit={move} className="flex flex-col gap-3 px-5 pt-[18px] pb-4">
      <h2 id="movettl" className="text-[15px] font-bold text-navy">
        {t.title(doc.title)}
      </h2>
      <p className="text-xs leading-normal text-muted">{t.help}</p>
      <fieldset className={LIST}>
        <legend className="sr-only">{t.destination}</legend>
        {destinations.map((d) => (
          <label key={d.id || 'out'} className="flex cursor-pointer items-center gap-2 border-b border-line px-2.5 py-2 text-xs text-navy last:border-b-0 hover:bg-soft pointer-coarse:min-h-11">
            <input type="radio" name="movetarget" value={d.id} checked={target === d.id} onChange={() => setTarget(d.id)} className="accent-action" />
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            {d.id === here && <span className="text-[11px] text-muted">{t.here}</span>}
          </label>
        ))}
      </fieldset>
      <p role="alert" className="min-h-4 text-xs text-risk">
        {error}
      </p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{common.cancel}</Button>
        <Button type="submit" variant="primary" disabled={target === here} aria-disabled={busy}>
          {busy ? t.moving : t.submit}
        </Button>
      </div>
    </form>
  );
}

export function MoveDocDialog({ doc, onClose }: { doc: CloudDoc | undefined; onClose: () => void }) {
  return (
    <Dialog open={doc !== undefined} onClose={onClose} labelledBy="movettl" className="w-[min(380px,calc(100vw-24px))]">
      {doc && <MovePanel key={doc.id} doc={doc} onClose={onClose} />}
    </Dialog>
  );
}
