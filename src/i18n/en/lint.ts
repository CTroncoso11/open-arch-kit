import type { lintEs } from '../es/lint.js';

export const lintEn: typeof lintEs = {
  usage: `Usage: open-arch-kit lint <file.oak|file.json|folder>... [options]

Looks at the finished drawing and says what a person would see wrong.

  --profile P          draft, standard (default), presentation or strict
  --format F           text (default) or json
  --themes T           light, dark, print (separated by commas)
  --widths N           widths in pixels of the place where it is seen, e.g. 930,358
  --rules R            only these rules, e.g. R02,G04
  --skip R             all rules but these
  --baseline A         what was already in this file does not block; new or worse does
  --write-baseline A   saves what there is today in that file
  --fix                fixes what it can and writes the file
  --dry-run            with --fix: shows the change and writes nothing
  --manual-routes      with --fix: may also change the lines placed by hand
  --lang es|en         language of the messages

A file oak-lint.json beside the diagram, or in the current folder, can set profile, themes,
widths, skip, limits and exceptions: [{"rule", "subject", "reason", "until"}].

Exit: 0 pass · 1 blocking findings · 2 wrong command or configuration · 3 something could not be measured`,
  noInput: 'The file or folder is missing.',
  badOption: (detail: string) => `Invalid option: ${detail}`,
  badValue: (flag: string, value: string, allowed: string) => `${flag}: “${value}” is not valid. Use ${allowed}.`,
  positiveNumbers: 'numbers bigger than 0',
  unknownRule: (name: string) => `The rule “${name}” does not exist.`,
  rulesAndSkip: 'Use --rules or --skip, not both.',
  dryRunAlone: '--dry-run goes with --fix.',
  missing: (path: string) => `Not found: ${path}`,
  notADiagram: (path: string) => `${path}: lint reads .oak or .json files.`,
  noDiagrams: (path: string) => `There are no diagrams in ${path}.`,
  badConfig: (path: string, detail: string) => `${path} is not valid: ${detail}`,
  badBaseline: (path: string, detail: string) => `Could not read the baseline ${path}: ${detail}`,
  staleBaseline: (path: string) => `The baseline ${path} was made with another profile or another version of the rules. Make it again with --write-baseline.`,
  wroteBaseline: (path: string) => `Baseline saved: ${path}`,
  severity: { critical: 'critical', high: 'high', medium: 'medium', info: 'note' },
  blocks: 'blocks',
  known: 'already there',
  excepted: (reason: string) => `exception: ${reason}`,
  invalid: 'The file has mistakes and cannot be drawn completely. To see them: open-arch-kit render <file>',
  pending: (rule: string, count: number, reason: string) => `not measured ${rule} (${count}): ${reason}`,
  status: { pass: 'pass', fail: 'fail', incomplete: 'incomplete' },
  summary: (status: string, files: number, total: number, blocking: number) => `${status.toUpperCase()} · files: ${files} · findings: ${total} · blocking: ${blocking}`,
  diffTitle: (path: string) => `Proposed change in ${path} (nothing was written):`,
  fixed: (path: string, changed: string) => `${path} fixed. Changed: ${changed || '—'}`,
  manual: (path: string, count: number) => `${path}: ${count} left alone, because they were placed by hand. To let lint change them, add --manual-routes.`,
  nothingToFix: (path: string) => `${path}: there is no automatic fix.`,
  left: (count: number) => `Left without a fix: ${count}`,
  needsSource: 'Pass text (.oak or JSON content) or path (a file), not both.',
  notEditable: 'lint reads .oak or JSON text. For another format, convert it first.',
  applyNeeds: 'To apply pass path, expectedRevision and patchId: a call with mode "preview" gives them.',
  stale: 'The file or the options changed since the preview. Ask for the preview again.',
};
