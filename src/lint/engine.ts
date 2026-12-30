import { applyPatch, fixDiagram } from 'oak-format/engine/visual-lint/fixes.js';
import { lint } from 'oak-format/engine/visual-lint/lint.js';

/** What the CLI and the tools ask of the engine; a test gives its own. */
export interface LintEngine {
  lint: typeof lint;
  fix: typeof fixDiagram;
  apply: typeof applyPatch;
}

export const ENGINE: LintEngine = { lint, fix: fixDiagram, apply: applyPatch };
