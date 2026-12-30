import { ruleInfo } from 'oak-format/engine/visual-lint/policy.js';
import type { Finding, Report, Status } from 'oak-format/engine/visual-lint/types.js';
import { lintTexts } from '../i18n/lint.js';

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, ' ');

function findingLine(file: string, finding: Finding): string {
  const t = lintTexts();
  const { source, id, severity, blocking, isKnown, suppressed, message } = finding;
  const place = source ? `${file}:${source.line}:${source.col}` : file;
  const marks = [t.severity[severity], ...(blocking ? [t.blocks] : []), ...(isKnown ? [t.known] : []), ...(suppressed ? [t.excepted(suppressed.reason)] : [])];
  return `${place}: ${id} ${ruleInfo(id).name} [${marks.join(', ')}] ${oneLine(message)}`;
}

/** What one file has, one line for each thing. */
export function reportLines(file: string, report: Report): string[] {
  const t = lintTexts();
  return [
    ...report.findings.map((finding) => findingLine(file, finding)),
    ...(report.valid ? [] : [`${file}: ${t.invalid}`]),
    ...report.pending.map(({ id, count, reason }) => `${file}: ${t.pending(id, count, oneLine(reason))}`),
  ];
}

/** The worst of several: a proven failure says more than what was left unmeasured. */
export const statusOf = (reports: readonly Report[]): Status => (reports.some((r) => r.status === 'fail') ? 'fail' : reports.some((r) => r.status === 'incomplete') ? 'incomplete' : 'pass');

export function summaryLine(reports: readonly Report[]): string {
  const t = lintTexts();
  const findings = reports.flatMap((r) => r.findings);
  return t.summary(t.status[statusOf(reports)], reports.length, findings.length, findings.filter((f) => f.blocking).length);
}
