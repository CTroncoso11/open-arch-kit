import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { currentDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { openerNow } from '../../store/popup';
import { useTools } from '../../store/tools';
import { InNotices } from '../shell/isles/places';
import { IconButton } from '../ui/IconButton';
import { INPUT } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import { findInCanvas, type FindHit } from './find';
import { activeCanvas } from './registry';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

function show(hit: FindHit | undefined): void {
  if (!hit) return;
  useSelection.getState().select(hit.selection);
  activeCanvas()?.reveal(hit.box);
}

/** Ctrl+F, over the notices: finds elements and shapes of the drawing by label, title, name, text or id; Enter / Shift+Enter cycle, Esc closes. */
export function FindBox() {
  const open = useTools((s) => s.findOpen);
  if (!open) return null;
  return (
    <InNotices>
      <FindForm />
    </InNotices>
  );
}

function FindForm() {
  const [query, setQuery] = useState('');
  const [asked, setAt] = useState(0);
  const revision = usePreview((s) => s.revision);
  const hits = useMemo(() => {
    const svg = activeCanvas()?.svg();
    return svg && revision >= 0 ? findInCanvas(svg, currentDoc(), query) : [];
  }, [query, revision]);
  // The drawing can lose results while the box is open.
  const at = Math.min(asked, Math.max(0, hits.length - 1));
  const [opener] = useState(openerNow);
  const close = (): void => {
    useTools.getState().setFindOpen(false);
    if (opener?.isConnected && opener !== document.body) opener.focus();
    else activeCanvas()?.focus?.();
  };

  useEffect(() => {
    setAt(0);
    show(hits[0]);
  }, [query]);

  const step = (delta: number): void => {
    if (hits.length === 0) return;
    const next = (at + delta + hits.length) % hits.length;
    setAt(next);
    show(hits[next]);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const t = canvasTexts().find;
  const count = query.trim() === '' ? '' : hits.length === 0 ? t.noResults : t.count(at + 1, hits.length);
  return (
    <div
      role="search"
      aria-label={t.label}
      className="pointer-events-auto order-1 flex max-w-full animate-grow items-center gap-1.5 rounded-[18px] bg-white p-1.5 pl-2.5 text-ink shadow-isle"
    >
      <input
        autoFocus
        type="search"
        aria-label={t.input}
        placeholder={t.placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKey}
        className={`${INPUT} w-52 min-w-0 shrink rounded-xl py-1 text-xs pointer-coarse:h-11`}
      />
      <span aria-live="polite" className="min-w-16 max-sm:min-w-0 text-center text-[11px] text-muted tabular-nums">
        {count}
      </span>
      <IconButton label={t.previous} variant="ghost" disabled={hits.length === 0} onClick={() => step(-1)}>
        <Glyph name="up" className="size-4" />
      </IconButton>
      <IconButton label={t.next} variant="ghost" disabled={hits.length === 0} onClick={() => step(1)}>
        <Glyph name="down" className="size-4" />
      </IconButton>
      <IconButton label={t.close} variant="ghost" onClick={close}>
        <Glyph name="close" className="size-4" />
      </IconButton>
    </div>
  );
}
