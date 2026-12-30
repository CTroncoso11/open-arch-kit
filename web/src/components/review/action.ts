import { RANK } from 'oak-format/engine/visual-lint/policy.js';
import type { Finding, Severity } from 'oak-format/engine/visual-lint/types.js';
import { reviewTexts } from '../../../../src/i18n/review-panel.ts';
import { useEditable, useView } from '../../store/doc';
import { useCurrentFile } from '../../store/workspace';
import type { Action } from '../shell/actions/types';
import type { BadgeTone } from '../ui/Isle';
import { activeFindings, useReview } from './store';

/** From the worst one to the least. */
export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'info'];

const TONES: Record<Severity, BadgeTone> = { critical: 'bad', high: 'bad', medium: 'warn', info: 'calm' };

export const worstOf = (findings: readonly Finding[]): Severity | undefined => [...findings].sort((a, b) => RANK[b.severity] - RANK[a.severity])[0]?.severity;

const toggle = (): void => {
  const { open, setOpen } = useReview.getState();
  setOpen(!open);
};

/** The button of the review, with what it found. Who cannot change the drawing has none. */
export function useReviewAction(): Pick<Action, 'badge' | 'counted' | 'tone' | 'hidden' | 'run'> {
  const isEditable = useEditable();
  const hasFile = useCurrentFile() !== undefined;
  const isElsewhere = useView()?.kind === 'file';
  const report = useReview((s) => s.report);
  const findings = activeFindings(report);
  const worst = worstOf(findings);
  return {
    hidden: !hasFile || !isEditable || isElsewhere,
    ...(worst ? { badge: findings.length, tone: TONES[worst], counted: reviewTexts().button(findings.length, reviewTexts().worst[worst]) } : {}),
    run: toggle,
  };
}
