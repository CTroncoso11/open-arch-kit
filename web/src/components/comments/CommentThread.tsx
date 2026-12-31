import { useEffect, useRef } from 'react';
import type { CommentView } from 'oak-format/engine/model/comments.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { useComments, writtenKey } from '../../store/comments';
import { docPlace, useDoc } from '../../store/doc';
import { Button } from '../ui/Button';
import { INPUT } from '../ui/TextInput';
import { focusComment, remove, reply, resolve } from './comment-actions';
import { collabTexts } from '../../../../src/i18n/collab.ts';

export function when(at: string): string {
  const d = new Date(at);
  return at === '' || Number.isNaN(d.getTime()) ? '' : d.toLocaleString(uiLang(), { dateStyle: 'short', timeStyle: 'short' });
}

function Byline({ by, at }: { by: string; at: string }) {
  return (
    <div className="flex items-baseline gap-1.5 text-[11px]">
      <b className="text-navy">{by || collabTexts().comments.anonymous}</b>
      <span className="text-muted">{when(at)}</span>
    </div>
  );
}

function ReplyBox({ c }: { c: CommentView }) {
  const key = writtenKey(useDoc(docPlace), c);
  const text = useComments((s) => s.written[key] ?? '');
  const setText = (next: string): void => useComments.getState().write(key, next);
  const t = collabTexts().comments;
  const send = (): void => {
    if (reply(c.id, text)) setText('');
  };
  return (
    <div className="flex gap-1.5">
      <input
        aria-label={t.reply}
        placeholder={t.replyPlaceholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') send();
        }}
        className={`${INPUT} py-1 text-xs`}
      />
      <Button onClick={send} disabled={text.trim() === ''}>
        {t.reply}
      </Button>
    </div>
  );
}

/** One comment with its replies; the focused one is outlined and scrolled into view. Without `commentable` it is only shown. */
export function CommentThread({ c, focused, commentable }: { c: CommentView; focused: boolean; commentable: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const t = collabTexts().comments;
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [focused]);
  return (
    <article
      ref={ref}
      aria-label={t.thread(c.n)}
      className={`mx-2.5 flex flex-col gap-2 rounded border px-2.5 py-2 ${focused ? 'border-brand bg-[#fdf3ea]' : 'border-line bg-white'} ${c.resolved ? 'opacity-75' : ''}`}
    >
      <button type="button" onClick={() => focusComment(c)} className="flex cursor-pointer items-start gap-2 text-left" title={t.showOnCanvas}>
        <span className={`grid size-5 flex-none place-items-center rounded-full text-[10.5px] font-bold text-white ${c.resolved ? 'bg-steel' : 'bg-prop'}`}>{c.n}</span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <Byline by={c.by} at={c.at} />
          <span className="text-xs whitespace-pre-wrap text-ink">{c.text}</span>
          {c.on !== undefined && <span className="font-mono text-[10.5px] text-muted">{t.on(c.on)}</span>}
        </span>
      </button>
      {c.replies.length > 0 && (
        <ol className="flex flex-col gap-1.5 border-l-2 border-line pl-2.5">
          {c.replies.map((r, i) => (
            <li key={i} className="flex flex-col gap-0.5">
              <Byline by={r.by} at={r.at} />
              <span className="text-xs whitespace-pre-wrap text-ink">{r.text}</span>
            </li>
          ))}
        </ol>
      )}
      {commentable && (
        <>
          <ReplyBox c={c} />
          <div className="flex gap-1.5">
            <Button onClick={() => resolve(c.id, !c.resolved)}>{c.resolved ? t.reopen : t.resolve}</Button>
            <Button variant="danger" onClick={() => remove(c.id)}>
              {t.remove}
            </Button>
          </div>
        </>
      )}
    </article>
  );
}
