import { lint } from 'oak-format/engine/visual-lint/lint.js';
import type { Finding } from 'oak-format/engine/visual-lint/types.js';
import { sizeOf } from '../convert/growth.js';
import { isPagesInput } from '../pages.js';

/** Past this many pieces, the check takes longer than the image that it saves. */
const MAX_PIECES = 1500;
const MAX_ISSUES = 5;
const EDGE = ' -> ';

/** One thing that looks wrong: which rule, where, how much, and what would put it right. */
export interface DrawingIssue {
  rule: string;
  severity: string;
  nodes?: string[];
  edges?: string[];
  /** The angle at which two lines cross, in degrees. */
  angle?: number;
  /** The part of the smaller box that is covered, from 0 to 1. */
  overlap?: number;
  value?: number;
  unit?: string;
  limit?: number;
  fix?: { kind: string; by?: [number, number]; to?: string | number };
}

export interface DrawingIssues {
  issues?: DrawingIssue[];
  moreIssues?: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** How much, under the name that says what it is; a rule without one of its own gives its value, unit and limit. */
function amount({ measurement: m }: Finding): Partial<DrawingIssue> {
  if (typeof m.angle === 'number') return { angle: round(m.angle) };
  if (typeof m.share === 'number') return { overlap: round(m.share) };
  return {
    ...(m.value === null ? {} : { value: round(m.value), unit: m.unit }),
    ...(m.value === null || m.threshold === null ? {} : { limit: round(m.threshold) }),
  };
}

function fixOf({ suggestions: [first] }: Finding): Pick<DrawingIssue, 'fix'> {
  if (!first) return {};
  const { kind, candidate } = first;
  if (candidate === undefined) return { fix: { kind } };
  return { fix: Array.isArray(candidate) ? { kind, by: [round(candidate[0]), round(candidate[1])] } : { kind, to: candidate } };
}

function issueOf(finding: Finding): DrawingIssue {
  const edges = finding.subject.filter((name) => name.includes(EDGE));
  const nodes = finding.subject.filter((name) => !name.includes(EDGE));
  return {
    rule: finding.rule,
    severity: finding.severity,
    ...(nodes.length > 0 ? { nodes } : {}),
    ...(edges.length > 0 ? { edges } : {}),
    ...amount(finding),
    ...fixOf(finding),
  };
}

/**
 * What can be seen wrong in a drawing, measured: an agent corrects it without asking for an image, which costs the server
 * much more. An empty list is a drawing where nothing stands out; no list, one that was not measured. The change is
 * already made, so it never fails.
 */
export async function issuesIn(data: unknown): Promise<DrawingIssues> {
  if (isPagesInput(data) || sizeOf(data).pieces > MAX_PIECES) return {};
  try {
    const { valid, findings } = await lint(JSON.stringify(data), { format: 'json' });
    if (!valid) return {};
    const seen = findings.filter(({ severity, suppressed }) => !suppressed && (severity === 'critical' || severity === 'high')).map(issueOf);
    const issues = [...new Map(seen.map((issue) => [JSON.stringify(issue), issue])).values()];
    return { issues: issues.slice(0, MAX_ISSUES), ...(issues.length > MAX_ISSUES ? { moreIssues: issues.length - MAX_ISSUES } : {}) };
  } catch {
    return {};
  }
}
