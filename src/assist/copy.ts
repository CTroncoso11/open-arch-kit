import type { Problem } from 'oak-format/engine/analysis/types.js';
import { formatError } from 'oak-format/engine/names.js';
import * as packs from 'oak-format/engine/model/four/pack.js';
import { wrongIn } from 'oak-format/engine/read-diagram.js';
import { commandByName, runCommand, type CommandCall } from '../commands/index.js';
import { serialize, unreadable } from '../doc-text.js';
import { activePage, isObject, isPagesDoc, viewOf, type JsonObject } from '../model/index.js';
import { loadSource } from '../source.js';
import type { AskDeps, AskInput } from './ask.js';
import { hiddenCommand } from './command-help.js';
import { problemReport } from './problem-text.js';

export interface TextEdit {
  old_text: string;
  new_text: string;
}

export interface CommandsDone {
  summary: string;
  detail?: string;
  /** Ids or JSON paths of what the commands changed or made. */
  touched: string[];
  changed: boolean;
}

/** A change that was not made: the copy is as it was. */
export class RefusedChange extends Error {
  constructor(
    message: string,
    /** The same reason for a person, who has no commands. */
    readonly forPerson?: string,
  ) {
    super(message);
  }
}

const formatNumber = (data: unknown): number => (isObject(data) && typeof data.format === 'number' ? data.format : 1);

const withLineEnd = (text: string): string => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

const sameText = (a: string, b: string): boolean => a.trimEnd() === b.trimEnd();

/** Where a piece is in a text, from the first line. */
function placesOf(text: string, piece: string): number[] {
  const places: number[] = [];
  for (let at = text.indexOf(piece); at >= 0; at = text.indexOf(piece, at + 1)) places.push(at);
  return places;
}

const lineOf = (text: string, at: number): number => text.slice(0, at).split('\n').length;

function notOnce(text: string, places: readonly number[], position: number): string {
  if (places.length === 0) return `edit ${position}: old_text was found 0 times. It must be exactly as in the file, with its spaces and without line numbers: read those lines again.`;
  const lines = places.slice(0, 10).map((at) => lineOf(text, at)).join(', ');
  return `edit ${position}: old_text was found ${places.length} times (lines ${lines}). Give more of the text around it, so that it is there once.`;
}

/** What a refused command gives in its place, with the names that this assistant has. */
function insteadText(instead: readonly string[] = []): string {
  if (instead.length === 0) return '';
  const known = instead.map((use) => {
    const [name = ''] = use.split(' ');
    return commandByName(name) && !hiddenCommand(name) ? use : 'edit_text';
  });
  return ` Use ${[...new Set(known)].join(' or ')}.`;
}

/** A call with no page of its own goes to the one that is open, where the person is looking. */
function onPage(doc: JsonObject, call: CommandCall, page: string | undefined): CommandCall {
  const at = isPagesDoc(doc) ? activePage(doc, page)?.id : undefined;
  return call.page === undefined && at !== undefined ? { ...call, page: at } : call;
}

type CopyPlace = Pick<AskInput, 'format' | 'text' | 'page'>;
type CopyDeps = Pick<AskDeps, 'validate' | 'boxes' | 'icons' | 'author' | 'now'>;

/** The diagram that the assistant changes. A change is made whole or it is refused, and the document of the person is never touched. */
export class WorkingCopy {
  private current: string;
  private loaded: { text: string; data: unknown; isWhole: boolean } | undefined;
  private checked: { text: string; problems: Problem[] } | undefined;

  constructor(
    private readonly place: CopyPlace,
    private readonly deps: CopyDeps,
  ) {
    this.current = place.text;
  }

  get text(): string {
    return this.current;
  }

  /** What the person gave, as it reads; undefined when it cannot be read. */
  get given(): JsonObject | undefined {
    const { data } = loadSource(this.place.text, this.place.format);
    return isObject(data) ? data : undefined;
  }

  get changed(): boolean {
    return !sameText(this.current, this.place.text);
  }

  /** What the text says, also when something in it is wrong; undefined when it cannot be read at all. */
  get data(): JsonObject | undefined {
    const { data } = this.load();
    return isObject(data) ? data : undefined;
  }

  /** The diagram of a page, the open one when none is given. */
  view(page = this.place.page): ReturnType<typeof viewOf> {
    return this.data && viewOf(this.data, page);
  }

  async problems(text = this.current): Promise<Problem[]> {
    if (this.checked?.text !== text) this.checked = { text, problems: await this.deps.validate(text, this.place.format) };
    return this.checked.problems;
  }

  /** Runs the commands in order, each on what the one before left. */
  async run(calls: readonly CommandCall[]): Promise<CommandsDone> {
    const text = this.current;
    const before = this.data;
    if (text.trim() === '') throw new RefusedChange('There is no diagram yet: make it with write_file.');
    if (!before || !this.load().isWhole) throw new RefusedChange(`The commands need a text that reads well.\n${problemReport(await this.problems(), text)}`);
    let doc = before;
    const touched = new Set<string>();
    const summaries: string[] = [];
    const details: string[] = [];
    for (const [i, own] of calls.entries()) {
      const call = onPage(doc, own, this.place.page);
      const result = runCommand(doc, call, {
        boxes: commandByName(call.name)?.needs?.boxes ? await this.deps.boxes(doc, call.page) : {},
        now: this.deps.now(),
        author: this.deps.author,
        icons: this.deps.icons(),
        unreadable,
        packs,
        refusal: wrongIn,
      });
      if (result.refused !== undefined) {
        const named = `${call.name}: `;
        const reason = result.refused.startsWith(named) ? result.refused.slice(named.length) : result.refused;
        const others = calls.length > 1 ? ' None of the commands of this call was run.' : '';
        throw new RefusedChange(`#${i + 1} ${named}${reason}${insteadText(result.instead)}${others}`, reason);
      }
      doc = result.doc ?? doc;
      for (const id of result.touched) touched.add(id);
      summaries.push(result.summary);
      if (result.detail !== undefined) details.push(result.detail);
    }
    if (doc !== before) this.current = this.written(doc, text);
    return { summary: summaries.join('; '), ...(details.length > 0 ? { detail: details.join('\n') } : {}), touched: [...touched], changed: this.current !== text };
  }

  /** Changes pieces of the text, each one of them there once when its turn comes. */
  edit(edits: readonly TextEdit[]): void {
    const eol = this.current.includes('\r\n') ? '\r\n' : '\n';
    const asHere = (piece: string): string => piece.replace(/\r?\n/g, eol);
    let text = this.current;
    const wrong: string[] = [];
    for (const [i, edit] of edits.entries()) {
      const old = asHere(edit.old_text);
      const places = placesOf(text, old);
      const [at] = places;
      if (at === undefined || places.length > 1) wrong.push(notOnce(text, places, i + 1));
      else text = text.slice(0, at) + asHere(edit.new_text) + text.slice(at + old.length);
    }
    if (wrong.length > 0) throw new RefusedChange(`Nothing was changed.\n${wrong.join('\n')}`);
    this.replace(text);
  }

  replace(text: string): void {
    const next = withLineEnd(text);
    const had = formatNumber(this.data);
    const { data } = loadSource(next, this.place.format);
    if (isObject(data) && formatNumber(data) < had) throw new RefusedChange(`The file has format ${had} and the new text has format ${formatNumber(data)}. Keep format ${had}: nothing was changed.`);
    this.current = next;
  }

  /** Undoes all that was changed. */
  restore(): void {
    this.current = this.place.text;
  }

  private load(): NonNullable<typeof this.loaded> {
    if (this.loaded?.text !== this.current) {
      const { data, errors } = loadSource(this.current, this.place.format);
      this.loaded = { text: this.current, data, isWhole: errors.length === 0 };
    }
    return this.loaded;
  }

  private written(doc: JsonObject, previous: string): string {
    try {
      return serialize(doc, this.place.format, previous);
    } catch (err) {
      throw new RefusedChange(`What the commands leave cannot be written: ${formatError(err)}`);
    }
  }
}
