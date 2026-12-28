import { useState, type FormEvent } from 'react';
import { MAX_NAME } from '../../api/identity';
import { useComments } from '../../store/comments';
import { usePresence } from '../../store/presence';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { INPUT } from '../ui/TextInput';
import { collabTexts } from '../../../../src/i18n/collab.ts';

/** Asked once, before the first comment: confirms this browser's presence name, which is written as `by`. */
export function AuthorDialog() {
  const open = useComments((s) => s.askAuthor);
  return open ? <AuthorForm /> : null;
}

function AuthorForm() {
  const [name, setName] = useState(() => usePresence.getState().me.name);
  const t = collabTexts().comments;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    useComments.getState().setAuthor(name);
  };
  return (
    <Dialog open onClose={() => useComments.getState().setAuthor(name)} labelledBy="authorttl">
      <form onSubmit={submit} className="flex flex-col gap-3 px-5 pt-[18px] pb-4">
        <h2 id="authorttl" className="text-[15px] font-bold text-navy">
          {t.authorQuestion}
        </h2>
        <Field label={collabTexts().common.name} htmlFor="authorname">
          <input id="authorname" autoFocus autoComplete="name" maxLength={MAX_NAME} value={name} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </Field>
        <p className="text-xs text-muted">{t.authorNote}</p>
        <div className="flex justify-end">
          <Button type="submit" variant="primary">
            {t.continue}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
