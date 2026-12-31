import { convertTexts } from '../i18n/convert.js';

/** Nobody reads more notes than these, nor a longer one: it has a name of the text inside. */
const MOST_NOTES = 500;
const NOTE_MAX = 1000;
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 3)}…` : text);

/** Deduplicated, ordered list of notes, in the editor language, about what a conversion could not carry over. */
export class Losses {
  private readonly counts = new Map<string, number>();
  /** Notes that did not fit in the list. */
  private omitted = 0;

  add(message: string): void {
    const isFull = this.counts.size >= MOST_NOTES;
    const note = isFull && message.length > NOTE_MAX ? undefined : cut(message, NOTE_MAX);
    const count = note === undefined ? 0 : (this.counts.get(note) ?? 0);
    if (note !== undefined && (count > 0 || !isFull)) this.counts.set(note, count + 1);
    else this.omitted++;
  }

  /** Notes a source line that could not be read. */
  skipped(line: string): void {
    this.add(convertTexts().common.skippedLine(cut(line.trim(), 60)));
  }

  list(): string[] {
    const notes = [...this.counts].map(([message, n]) => (n > 1 ? convertTexts().common.repeated(message, n) : message));
    return this.omitted > 0 ? [...notes, convertTexts().common.moreNotes(this.omitted)] : notes;
  }
}
