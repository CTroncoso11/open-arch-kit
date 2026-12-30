import { useEffect, useMemo, useState } from 'react';
import type { Version } from '../../../api/cloud';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { sameJson } from '../../../../../src/model/list-pairs.ts';
import { DrawingError } from '../../../drawing/client';
import { drawing } from '../../../drawing/index';
import { currentFileDoc, useDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { SheetThumb } from '../../shell/start/TemplateGallery';
import { Button } from '../../ui/Button';
import { Glyph } from '../../ui/Glyph';
import { IconButton } from '../../ui/IconButton';
import { ConfirmRow } from '../ConfirmRow';
import { PanelFrame } from '../connectors/PanelFrame';
import { changesSince, contentSummary, dayLabel, kindOf, timeLabel, versionName } from './content';
import type { Held } from './useContent';

const t = collabTexts().versions;
const common = collabTexts().common;

export type Question = 'restore' | 'remove';

/** Lets the canvas notice explain that the drawing worker must be reloaded or is not supported. */
export function reportWorkerError(err: unknown): void {
  if (err instanceof DrawingError && (err.reason === 'missing' || err.reason === 'unsupported')) {
    usePreview.setState({ error: err.message, errorReason: err.reason, diagnostics: [] });
  }
}

/** The rendered page of a version for its thumbnail: undefined while it loads, null when it cannot be drawn. */
function useSheet(content: JsonObject | undefined): string | null | undefined {
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setHtml(undefined);
    if (!content) return;
    let alive = true;
    drawing.preview('version.json', JSON.stringify(content), undefined, undefined, 'thumbnail').then(
      (out) => alive && setHtml(out.html),
      (err: unknown) => {
        if (!alive) return;
        reportWorkerError(err);
        setHtml(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [content]);
  return html;
}

interface VersionDetailProps {
  version: Version;
  held: Held | undefined;
  onRetry: () => void;
  /** On a phone the title of the panel already names the version. */
  compact: boolean;
  readOnly: boolean;
  busy: boolean;
  error: string;
  asking: Question | undefined;
  onAsk: (question: Question | undefined) => void;
  onRemove: () => void;
  onRestore: (content: JsonObject) => void;
  onCompare: (content: JsonObject, summary: string) => void;
}

/** What a version holds, how it differs from the diagram now, and what can be done with it. */
export function VersionDetail({ version, held, onRetry, compact, readOnly, busy, error, asking, onAsk, onRemove, onRestore, onCompare }: VersionDetailProps) {
  const name = versionName(version);
  const content = held?.content;
  const sheet = useSheet(content);
  const file = useDoc((s) => s.file);
  const text = useDoc((s) => s.text);
  const { summary, changes, isSame } = useMemo(() => {
    const current = content && currentFileDoc();
    const isSame = !!current && sameJson(content, current);
    return { summary: content ? contentSummary(content) : '', changes: isSame ? t.same : current ? changesSince(content, current) : '', isSame };
    // `currentFileDoc` reads both of them.
  }, [content, file, text]);

  let question;
  if (asking === 'remove') {
    question = (
      <ConfirmRow label={t.confirmRemove} confirm={t.yesRemove} danger busy={busy} onCancel={() => onAsk(undefined)} onConfirm={onRemove}>
        {t.removeQuestion(name)}
      </ConfirmRow>
    );
  } else if (asking === 'restore' && content) {
    question = (
      <ConfirmRow label={t.confirmRestore} confirm={t.yesRestore} onCancel={() => onAsk(undefined)} onConfirm={() => onRestore(content)}>
        {t.restoreQuestion(name)}
      </ConfirmRow>
    );
  }

  return (
    <PanelFrame
      label={t.preview}
      alert={error}
      question={question}
      notice={changes && <p className="line-clamp-3 text-xs leading-snug text-muted">{changes}</p>}
      actions={
        <>
          <Button className="max-sm:flex-1" title={t.compareTitle} disabled={!content || isSame} onClick={() => content && onCompare(content, changes || summary)}>
            {t.compare}
          </Button>
          {!readOnly && (
            <Button variant="primary" className="max-sm:flex-1" disabled={!content || isSame} onClick={() => onAsk('restore')}>
              {t.restore}
            </Button>
          )}
        </>
      }
    >
      <div className="flex min-h-7 items-center gap-2">
        <div className="min-w-0 flex-1">
          {!compact && <h3 className="truncate text-[15px] leading-5 font-bold text-navy">{name}</h3>}
          <p className="text-xs text-muted">{[`${dayLabel(version.createdAt)}, ${timeLabel(version.createdAt)}`, version.author].filter(Boolean).join(' · ')}</p>
        </div>
        {version.removable && (
          <IconButton label={t.removeLabel(name)} variant="ghost" className="-mr-1.5 text-muted! hover:text-risk! pointer-coarse:-my-2 pointer-coarse:-mr-3" onClick={() => onAsk('remove')}>
            <Glyph name="remove" className="size-4" />
          </IconButton>
        )}
      </div>
      {held?.error === undefined ? (
        <>
          <SheetThumb html={sheet} label={name} kind={(content && kindOf(content)) ?? 'flow'} className="rounded-[13px] border" />
          <p aria-live="polite" className="text-[13px] leading-snug text-ink">
            {content ? summary : t.loading}
          </p>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <p aria-live="polite" className="max-w-[38ch] text-[13px] leading-snug text-risk">
            {held.error}
          </p>
          <Button onClick={onRetry}>{common.retry}</Button>
        </div>
      )}
    </PanelFrame>
  );
}
