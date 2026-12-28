import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { Glyph } from '../ui/Glyph';
import { inMs, marginOf } from './trace-bars';

/** What is left until the limit, or by how much it goes over: in words and with an icon, not only with a colour. */
export function CallMargin({ totalMs, limitMs, className = '' }: { totalMs: number; limitMs: number | undefined; className?: string }) {
  const t = casesPanelTexts().traces;
  const margin = marginOf(totalMs, limitMs);
  if (margin === undefined) return null;
  const isOver = margin < 0;
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 font-bold ${isOver ? 'text-risk' : 'text-[color-mix(in_srgb,var(--color-ok)_80%,var(--color-ink))]'} ${className}`}>
      <Glyph name={isOver ? 'notice' : 'check'} className="size-4 flex-none" />
      {isOver ? t.over(inMs(-margin)) : margin === 0 ? t.exact : t.left(inMs(margin))}
    </span>
  );
}
