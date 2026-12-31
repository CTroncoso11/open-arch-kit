import { commentsOf } from 'oak-format/engine/model/comments.js';
import { useComments, writtenKey } from '../../store/comments';
import { docPlace, useCommentable, useDoc, useParsedDoc } from '../../store/doc';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { INPUT } from '../ui/TextInput';
import { PanelInfo } from '../shell/panels/PanelHeader';
import { submitDraft } from './comment-actions';
import { CommentThread } from './CommentThread';
import { collabTexts } from '../../../../src/i18n/collab.ts';

function Composer() {
  const draft = useComments((s) => s.draft);
  const key = writtenKey(useDoc(docPlace));
  const text = useComments((s) => s.written[key] ?? '');
  const setText = (next: string): void => useComments.getState().write(key, next);
  if (!draft) return null;
  const t = collabTexts().comments;
  const cancel = (): void => {
    setText('');
    useComments.getState().setDraft(undefined);
  };
  const save = (): void => {
    if (submitDraft(text)) setText('');
  };
  return (
    <section aria-label={t.newComment} className="mx-2.5 flex flex-col gap-2 rounded border border-prop bg-prop-soft px-2.5 py-2">
      <span className="text-[11px] font-bold text-[#5e4a00]">{draft.on !== undefined ? t.newCommentOn(draft.on) : t.newComment}</span>
      <textarea
        autoFocus
        aria-label={t.text}
        rows={3}
        value={text}
        placeholder={t.placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          cancel();
        }}
        className={`${INPUT} resize-y text-xs`}
      />
      <div className="flex justify-end gap-1.5">
        <Button onClick={cancel}>{collabTexts().common.cancel}</Button>
        <Button variant="primary" disabled={text.trim() === ''} onClick={save}>
          {t.submit}
        </Button>
      </div>
    </section>
  );
}

/** Review threads of the diagram on the canvas: filter, reply, resolve or reopen, delete, click to find the pin. */
export function CommentsPanel() {
  const t = collabTexts().comments;
  const doc = useParsedDoc();
  const unresolvedOnly = useComments((s) => s.unresolvedOnly);
  const focus = useComments((s) => s.focus);
  const commentable = useCommentable();
  const all = doc ? commentsOf(doc) : [];
  const shown = all.filter((c) => !unresolvedOnly || !c.resolved || c.id === focus);
  const pending = all.filter((c) => !c.resolved).length;
  return (
    <aside aria-label={t.title} className="flex min-h-0 min-w-0 flex-col bg-white">
      <PanelInfo>
        <span className="truncate">{t.count(pending, all.length)}</span>
      </PanelInfo>
      <div className="border-b border-line px-3.5 py-2">
        <Checkbox label={t.unresolvedOnly} checked={unresolvedOnly} onChange={useComments.getState().setUnresolvedOnly} className="text-ink" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto py-2.5">
        <Composer />
        {shown.map((c) => (
          <CommentThread key={c.id} c={c} focused={c.id === focus} commentable={commentable} />
        ))}
        {shown.length === 0 && (
          <p className="px-3.5 py-6 text-center text-xs text-muted">
            {all.length > 0 ? t.noneUnresolved : commentable ? t.emptyHelp : t.empty}
          </p>
        )}
      </div>
    </aside>
  );
}
