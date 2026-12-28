import type { Locator } from 'playwright';
import { Trouble, type Person } from '../real-use/person.js';
import { KEY, type FakeModel } from './model.js';

/* What a person does with the assistant: connect it, ask, wait, apply. */

const ANSWER_MS = 12_000;

export class Talk {
  private readonly t;
  private readonly common;

  constructor(
    readonly person: Person,
    readonly model: FakeModel,
  ) {
    this.t = person.words.collab;
    this.common = this.t.common;
  }

  /** The panel, or the sheet of a phone. */
  panel(): Locator {
    return this.person.page.getByRole('complementary', { name: this.t.assist.title, exact: true });
  }

  async open(): Promise<void> {
    const { person } = this;
    if (await this.panel().isVisible()) return;
    if (person.isTouch) {
      await person.open('assist');
    } else {
      person.doing = ['open with the keyboard', 'the assistant'];
      await person.page.keyboard.press('Control+j');
    }
    await person.finds(this.panel(), 'the assistant');
  }

  async connect(): Promise<void> {
    const { person, t } = this;
    const { assistSettings: words } = t;
    await this.open();
    await person.button(t.assist.connect, this.panel(), { leaves: true });
    const dialog = person.page.getByRole('dialog', { name: t.connectAi.title, exact: true });
    await person.press(dialog.getByText(words.other, { exact: true }), words.other);
    await person.write(words.baseUrl, this.model.url, dialog);
    person.doing = ['write', 'the key'];
    await dialog.getByLabel(words.apiKey, { exact: true }).fill(KEY);
    await person.write(words.model, 'fake-model', dialog);
    await person.button(words.save, dialog, { leaves: true });
    await dialog.waitFor({ state: 'hidden' });
  }

  async ask(prompt: string): Promise<void> {
    const { person, t } = this;
    await this.open();
    person.doing = ['ask the assistant', prompt];
    await this.panel().getByRole('textbox', { name: t.assist.requestLabel, exact: true }).fill(prompt);
    await person.button(t.assist.send, this.panel(), { leaves: true });
  }

  last(): Locator {
    return this.panel().getByRole('list', { name: this.t.assist.history, exact: true }).locator('> li').last();
  }

  /** Waits until the last request ends as it must: `ready`, `error`, `applied`. */
  async ends(status: string): Promise<void> {
    this.person.doing = ['wait for the assistant to be', status];
    const end = performance.now() + ANSWER_MS;
    for (;;) {
      const now = await this.last().getAttribute('data-entry');
      if (now === status) return;
      // What another person changed is joined in the background, so the answer is still `ready` for a moment.
      const isMoving = now === 'pending' || (now === 'ready' && status === 'applied');
      if (!isMoving || performance.now() > end) throw new Trouble({ what: 'a request does not end as it must', expected: status, got: `${now}\n${await this.last().innerText()}\n${this.model.problems.join('\n')}` });
      await this.person.page.waitForTimeout(50);
    }
  }

  async says(words: string | RegExp): Promise<void> {
    await this.person.finds(this.last().getByText(words), String(words));
  }

  async apply(): Promise<void> {
    await this.person.button(this.common.apply, this.last(), { leaves: true });
    await this.ends('applied');
  }

  /** A change that takes most of the diagram away asks twice. */
  async applySure(): Promise<void> {
    const { confirmApply, wipeAndApply } = this.t.preview;
    await this.person.button(confirmApply, this.last(), { leaves: true });
    await this.person.button(wipeAndApply, this.last(), { leaves: true });
    await this.ends('applied');
  }

  /** The bar over the drawing while it shows a change that nobody applied. */
  bar(): Locator {
    return this.person.page.getByRole('region', { name: this.t.proposalView.label, exact: true });
  }

  /** The change in the drawing. On a phone the assistant goes away meanwhile. */
  async see(): Promise<void> {
    await this.person.button(this.t.preview.see, this.last(), { leaves: true });
    await this.person.finds(this.bar(), this.t.proposalView.label);
  }

  /** From the bar: the assistant is not always there to tell when it ended. */
  async applyFromBar(): Promise<void> {
    await this.person.button(this.common.apply, this.bar(), { leaves: true });
    this.person.doing = ['wait for the end of', this.t.proposalView.label];
    await this.bar().waitFor({ state: 'hidden' });
  }

  async stop(): Promise<void> {
    await this.person.button(this.t.assist.stop, this.panel(), { leaves: true });
  }

  async addPicture(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
    this.person.doing = ['add', file.name];
    await this.panel().locator('input[type=file]').setInputFiles(file);
    await this.person.finds(this.panel().getByRole('list', { name: this.t.assist.pictures.list, exact: true }), 'the small image');
  }
}

/** A fault when it is not so. */
export function must(is: boolean, what: string, got: string): void {
  if (!is) throw new Trouble({ what, expected: 'yes', got: got.slice(0, 1500) });
}
