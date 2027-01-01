import * as packs from 'oak-format/engine/model/four/pack.js';
import { wrongIn } from 'oak-format/engine/read-diagram.js';
import type { CommandCtx, CommandResult } from './commands/index.js';
import { unreadable } from './doc-text.js';

/** What the commands need when nobody but an agent looks at the file: the readers that the panel leaves out of its first load. */
export const FILE_READERS: Pick<CommandCtx, 'unreadable' | 'packs' | 'refusal'> = { unreadable, packs, refusal: wrongIn };

export interface BatchReport {
  /** What each command says, in order. */
  summary: string;
  /** Extra lines the commands add after the summary. */
  detail?: string;
  /** Ids or JSON paths of what the commands changed or made. */
  touched: string[];
  /** The same by command, in order. */
  done: Done[];
}

/** What one command did, as data: its name and what it changed or made. */
export interface Done {
  command: string;
  ids: string[];
}

/** Puts together what the commands that run one after another say. */
export class Batch {
  private readonly touched = new Set<string>();
  private readonly summaries: string[] = [];
  private readonly done: Done[] = [];
  private readonly details: string[] = [];

  add(command: string, { summary, detail, touched }: Pick<CommandResult, 'summary' | 'detail' | 'touched'>): void {
    this.done.push({ command, ids: touched });
    for (const id of touched) this.touched.add(id);
    this.summaries.push(summary);
    if (detail !== undefined) this.details.push(detail);
  }

  report(): BatchReport {
    return {
      summary: this.summaries.join('; '),
      ...(this.details.length > 0 && { detail: this.details.join('\n') }),
      touched: [...this.touched],
      done: this.done,
    };
  }
}
