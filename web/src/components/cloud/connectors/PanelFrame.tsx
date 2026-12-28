import type { ReactNode, RefObject } from 'react';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { Button, TOUCH_TARGET } from '../../ui/Button';
import type { Delivery, SiteId } from './sites';

const t = connectorsTexts();
export const NOTE = 'text-[11px] leading-snug text-muted';

interface PanelFrameProps {
  label: string;
  /** Shown over the footer, always in sight. */
  alert?: string;
  notice?: ReactNode;
  actions?: ReactNode;
  /** Replaces the whole footer while a question is open. */
  question?: ReactNode;
  /** Screen-reader announcement; undefined hides the live region (a visible status already speaks instead). */
  status?: ReactNode;
  frameRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** The frame of a site in the panel: a scrollable body, an alert over the footer and the footer itself. */
export function PanelFrame({ label, alert, notice, actions, question, status, frameRef, children }: PanelFrameProps) {
  return (
    <section ref={frameRef} aria-label={label} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4 *:shrink-0">{children}</div>
      {alert && !question && (
        <p role="alert" className="flex-none border-t border-line px-5 py-2 text-xs text-risk">
          {alert}
        </p>
      )}
      {question ? (
        <footer className="flex flex-none flex-col border-t border-line bg-soft px-5 py-3">{question}</footer>
      ) : (
        <footer className="flex flex-none flex-col gap-2 border-t border-line bg-soft px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">{notice}</div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">{actions}</div>
        </footer>
      )}
      {status !== undefined && (
        <span role="status" className="sr-only">
          {status}
        </span>
      )}
    </section>
  );
}

interface SiteHeadingProps {
  site: SiteId;
  compact: boolean;
  onBack: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** The title of the chosen site, with the way back to the list on a phone. */
export function SiteHeading({ site, compact, onBack, headingRef }: SiteHeadingProps) {
  return (
    <div className="flex items-center gap-2">
      {compact && (
        <Button variant="ghost" className="shrink-0" onClick={onBack}>
          <span aria-hidden="true">←</span>
          {t.back}
        </Button>
      )}
      <h3 ref={headingRef} tabIndex={-1} className="min-w-0 text-[15px] font-bold text-navy outline-none">
        {t.names[site]}
      </h3>
    </div>
  );
}

interface LinkNoticeProps {
  /** Whether the link of the connectors is already made. */
  exists: boolean;
  /** What happens to the link when there is none yet. */
  first: string;
  onSeeLink: () => void;
}

/** Who can see the diagram: it goes beside every button that copies or sends the link. */
export function LinkNotice({ exists, first, onSeeLink }: LinkNoticeProps) {
  return (
    <p className={NOTE}>
      <strong className="font-bold text-navy">{t.publicStrong}</strong> <span>{exists ? t.publicExists : first}</span>{' '}
      {exists && <TextButton onClick={onSeeLink}>{t.seeLink}</TextButton>}
    </p>
  );
}

/** A button inside a sentence. */
export function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`cursor-pointer font-bold text-ink underline ${TOUCH_TARGET}`}>
      {children}
    </button>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-0.5">
    <dt className="font-bold text-navy">{name}</dt>
    <dd className="text-muted">{children}</dd>
  </div>
);

/** How the diagram looks in the place, and what happens there when it changes. */
export function SiteFacts({ gives }: { gives: Delivery }) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-xs">
      <Fact name={t.look}>{t.looks[gives]}</Fact>
      <Fact name={t.change}>{t.changes[gives]}</Fact>
    </dl>
  );
}
