import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, BrowserContext, FrameLocator, Locator, Page } from 'playwright';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import { ROOT } from '../../browser-lab.js';
import type { Mismatch } from '../lib.js';
import type { Measures, Problem } from './measure-page.js';
import { WORDS, wordPath, type Words } from './words.js';

/* Someone in front of the editor: finds things by what the screen says, and presses them with a mouse or a finger. */

export const SCREENS = { mouse: { width: 1280, height: 800 }, touch: { width: 390, height: 844 } } as const;

export interface Seat {
  screen: keyof typeof SCREENS;
  lang: Lang;
  theme: 'light' | 'dark';
}

/** Files mode asks if the server is one for teams, and this one says no with a 404. */
const TEAM_PROBE = '/api/cloud/config';
const FIND_MS = 6000;
const SAVE_MS = 6000;
const PLAY_MS = 6000;
const FOCUS_MS = 400;
const ESCAPE_MS = 1000;
const UNDO_MAX = 80;
const TURNS_MAX = 40;
/** The ways of playing, and trying it by touch: each one has its button in the dock while something plays. */
export type PlayMode = 'build' | 'walkthrough' | 'pulse' | 'scene' | 'touch';
/** What opens a card beside the drawing, or a sheet on the phone. */
type PanelId = 'shapes' | 'props' | 'styles' | 'steps' | 'assist';

const LOCALES: Readonly<Record<Lang, string>> = { es: 'es-CL', en: 'en-US' };

/** Lato from the repo: with Google's, the network would decide where the texts end. */
const latoCss = (): string => {
  const dir = join(ROOT, 'web', 'public', 'fonts');
  const faces = JSON.parse(readFileSync(join(dir, 'lato.json'), 'utf8')) as { file: string; weight: number; unicodeRange: string }[];
  return faces.map(({ file, weight, unicodeRange }) => `@font-face{font-family:'Lato';font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(join(dir, file)).toString('base64')}) format('woff2');unicode-range:${unicodeRange}}`).join('\n');
};
let lato: string | undefined;

/** A window for one case, with its measures inside every page and frame, and nothing from the internet. */
export async function openWindow(browser: Browser, { screen, lang, theme }: Seat, measures: string): Promise<BrowserContext> {
  const isTouch = screen === 'touch';
  const context = await browser.newContext({ viewport: SCREENS[screen], hasTouch: isTouch, isMobile: isTouch, colorScheme: theme, locale: LOCALES[lang], acceptDownloads: true });
  context.setDefaultTimeout(FIND_MS);
  await context.addInitScript({ content: measures });
  await context.route(/^https:/, (route) => route.fulfill({ contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: route.request().url().includes('Lato') ? (lato ??= latoCss()) : '' }));
  return context;
}

/** What a page complains about while someone uses it. */
export function listenTo(page: Page): string[] {
  const complaints: string[] = [];
  page.on('pageerror', (error) => complaints.push(error.message));
  page.on('console', (message) => {
    if ((message.type() === 'error' || message.type() === 'warning') && !message.location().url.endsWith(TEAM_PROBE)) complaints.push(message.text());
  });
  return complaints;
}

export const asMismatch = ({ what, expected, got }: Problem): Mismatch => ({ what, expected, got });

/** Runs a measure of `measure-page.ts` on an element. */
export function measured<K extends keyof Measures>(where: Locator, name: K, isTouch = false): Promise<ReturnType<Measures[K]>> {
  return where.evaluate((el, asked) => (globalThis as unknown as { oakMeasures: Measures }).oakMeasures[asked.name](el, asked.isTouch) as ReturnType<Measures[K]>, { name, isTouch });
}

/** What a step could not find or did not see; it ends the case. */
export class Trouble extends Error {
  constructor(readonly mismatch: Mismatch) {
    super(mismatch.what);
  }
}

export class Person {
  readonly words: Words;
  readonly isTouch: boolean;
  readonly complaints: string[];
  readonly problems: Problem[] = [];
  private empty = '';
  /** What it was doing, and with what, to tell where a case stopped. */
  doing: readonly [act: string, thing: string] = ['open', 'the editor'];

  constructor(
    readonly page: Page,
    seat: Seat,
    private readonly dir: string,
    readonly file: string,
  ) {
    this.words = WORDS[seat.lang];
    this.isTouch = seat.screen === 'touch';
    this.complaints = listenTo(page);
  }

  /* ---------- hands ---------- */

  async press(target: Locator, name: string, { leaves = false }: { leaves?: boolean } = {}): Promise<void> {
    this.doing = ['press', name];
    await (this.isTouch ? target.tap() : target.click());
    await this.settle();
    if (!leaves) await this.keepsFocus(`pressing «${wordPath(this.words, name)}»`, name);
  }

  /** What opens may take the focus a moment later. */
  private async keepsFocus(after: string, name: string): Promise<void> {
    const end = performance.now() + FOCUS_MS;
    while (!(await measured(this.page.locator('body'), 'hasFocus'))) {
      if (performance.now() > end) {
        this.problems.push({ what: `the focus is lost after ${after}`, expected: 'the focus on the control, or on what it opens', got: `after «${name}» nothing has the focus: Tab starts again from the top of the page` });
        return;
      }
      await this.page.waitForTimeout(40);
    }
  }

  button(name: string, inside: Locator | Page = this.page, options?: { leaves?: boolean }): Promise<void> {
    return this.press(inside.getByRole('button', { name, exact: true }).last(), name, options);
  }

  role(role: 'tab' | 'radio' | 'checkbox', name: string): Promise<void> {
    return this.press(this.page.getByRole(role, { name, exact: true }).last(), name);
  }

  async write(label: string, text: string, inside: Locator | Page = this.page): Promise<void> {
    this.doing = ['write in', label];
    const field = inside.getByRole('textbox', { name: label, exact: true }).or(inside.getByRole('spinbutton', { name: label, exact: true })).or(inside.getByRole('combobox', { name: label, exact: true })).last();
    await field.fill(text);
    await (this.isTouch ? field.blur() : field.press('Tab'));
    await this.settle();
  }

  async choose(label: string, option: string | RegExp, inside: Locator | Page = this.page): Promise<void> {
    this.doing = ['choose', `${option} in ${label}`];
    const list = inside.getByRole('combobox', { name: label, exact: true }).last();
    const written = typeof option === 'string' ? option : ((await list.locator('option').filter({ hasText: option }).first().textContent()) ?? '');
    await list.selectOption({ label: written });
    await this.settle();
  }

  async finds(target: Locator, name: string, timeout = FIND_MS): Promise<void> {
    this.doing = ['find', name];
    await target.first().waitFor({ timeout });
  }

  /** Two frames: what a press changes is on the screen. */
  settle(): Promise<void> {
    return this.page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  }

  /* ---------- the file and the drawing ---------- */

  text(): string {
    return readFileSync(join(this.dir, this.file), 'utf8');
  }

  /** The file saves by itself: waits until it says what it must. */
  async reads(what: string, isRight: (text: string) => boolean): Promise<void> {
    this.doing = ['read in the file', what];
    const end = performance.now() + SAVE_MS;
    while (!isRight(this.text())) {
      if (performance.now() > end) throw new Trouble({ what: `the file does not get ${what}`, expected: what, got: this.text() });
      await this.page.waitForTimeout(60);
    }
  }

  canvas(): Locator {
    return this.page.getByRole('region', { name: this.words.canvas.panel.label, exact: true });
  }

  /** The editor draws in two frames and shows one. */
  drawing(): FrameLocator {
    return this.canvas().getByTitle(this.words.canvas.panel.preview, { exact: true }).filter({ visible: true }).contentFrame();
  }

  /** A text that the picture shows; its hidden notes say the names too. */
  drawn(text: string | RegExp): Locator {
    return this.drawing().locator('text').filter({ hasText: text, visible: true }).first();
  }

  async sees(...texts: string[]): Promise<void> {
    for (const text of texts) {
      this.doing = ['see in the drawing', text];
      await this.drawn(text).waitFor();
    }
  }

  /** Where a text of the drawing is, when it does not move any more. */
  private async placeOf(text: string): Promise<{ x: number; y: number; width: number; height: number }> {
    const end = performance.now() + FIND_MS;
    for (let before = ''; ; ) {
      const box = await this.drawn(text).boundingBox();
      const place = JSON.stringify(box);
      if (box && place === before) return box;
      if (performance.now() > end) throw new Trouble({ what: 'a piece of the drawing has no place, or does not stop', expected: text, got: place });
      before = place;
      await this.page.waitForTimeout(60);
    }
  }

  async pressDrawn(text: string, times = 1): Promise<void> {
    this.doing = ['press in the drawing', text];
    const box = await this.placeOf(text);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    for (let i = 0; i < times; i++) await (this.isTouch ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y));
    await this.settle();
  }

  /* ---------- the usual ways of the editor ---------- */

  /** What the open case must answer: its field is behind the choice of the case, which hides the steps while it is open. */
  async expects(answer: string): Promise<void> {
    const { noExpect, expect } = this.words.cases.cases;
    await this.button(noExpect);
    await this.write(expect, answer);
    await this.press(this.page.getByRole('button', { expanded: true, name: new RegExp(`^${this.words.cases.cases.expects} `) }), 'expects');
  }

  async newDiagram(kind: string): Promise<void> {
    const { shell } = this.words;
    await this.button(shell.start.newDiagram);
    await this.write(shell.newDiagram.name, this.file.replace(/\.oak$/, ''));
    await this.button(kind, this.page.getByRole('dialog'), { leaves: true });
    this.doing = ['get a canvas', kind];
    await this.canvas().waitFor();
    this.empty = this.text();
  }

  /** A file that was already in the folder. */
  async openFile(): Promise<void> {
    this.empty = this.text();
    const row = this.page.getByRole('button', { name: new RegExp(`^${this.file.replace('.', '\\.')}`) }).first();
    await this.press(row, this.file, { leaves: true });
    await this.canvas().waitFor();
  }

  /** Boxes in a row, each one joined to the one before. */
  async boxes(first: string, ...rest: string[]): Promise<void> {
    const { canvas } = this.words;
    await this.button(canvas.blankHint.addFirst, this.page, { leaves: true });
    await this.drawing().locator('text').first().waitFor();
    if (this.isTouch) await this.pressDrawn((await this.drawing().locator('text').first().textContent()) ?? '', 2);
    else await this.page.keyboard.press('F2');
    await this.named(canvas.contextMenu.rename, first);
    for (const name of rest) {
      const next = canvas.plus.addNext(canvas.plus.sides.right);
      if (this.isTouch) await this.press(this.drawing().getByRole('button', { name: next, exact: true }), next, { leaves: true });
      else await this.page.keyboard.press('Alt+ArrowRight');
      await this.named(canvas.nextMenu.stepName, name);
    }
    await this.button(canvas.zoom.fitTitle);
  }

  /** Nothing chosen: a press where the drawing has nothing and nothing floats over it. */
  async letGo(): Promise<void> {
    this.doing = ['press', 'an empty place of the canvas'];
    const position = await this.canvas().evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      for (let y = 90; y < height; y += 60) for (let x = 14; x < width; x += 60) if (el.contains(document.elementFromPoint(left + x, top + y))) return { x, y };
      return { x: 14, y: 90 };
    });
    await (this.isTouch ? this.canvas().tap({ position }) : this.canvas().click({ position }));
    await this.settle();
  }

  private async named(field: string, name: string): Promise<void> {
    this.doing = ['give a name', name];
    const input = this.page.getByRole('textbox', { name: field, exact: true });
    await input.fill(name);
    await input.press('Enter');
    await this.sees(name);
  }

  /**
   * Opens a panel unless it is there: from the rail or the dock with a mouse, and from the menu of the dock with a finger.
   * While something is chosen a phone has the actions of the selection in the dock, so it is asked for by its name.
   */
  async open(id: PanelId): Promise<void> {
    if (await this.page.locator(`[data-panel="${id}"]:not([inert])`).isVisible()) return;
    const { actions, menu, popups, search, zones } = this.words.isles;
    const name = actions[id];
    const starts = new RegExp(`^${name}`);
    if (!this.isTouch) {
      const bar = this.page.getByRole('toolbar', { name: id === 'shapes' ? zones.tools : zones.panels, exact: true });
      await this.button(name, bar);
      return;
    }
    const holder = id === 'shapes' ? popups.add : popups.panels;
    const inDock = this.page.getByRole('button', { name: holder, exact: true });
    if (await inDock.isVisible()) {
      await this.press(inDock, holder);
      await this.press(this.page.getByRole('menuitemcheckbox', { name: starts }), name);
      return;
    }
    await this.button(menu);
    await this.press(this.page.getByRole('menuitem', { name: new RegExp(`^${search.open}`) }), search.open, { leaves: true });
    await this.write(search.label, name);
    await this.press(this.page.getByRole('option', { name: starts }).first(), name);
  }

  /** Opens one of the panels of the side: the properties, or a tab of the styles. */
  async side(tab?: string): Promise<void> {
    if (tab === undefined) return this.open('props');
    if (!(await this.page.getByRole('tab', { name: tab, exact: true }).isVisible())) await this.open('styles');
    await this.role('tab', tab);
  }

  /** The sheets of the phone cover the drawing. */
  async closeSheet(): Promise<void> {
    if (!this.isTouch) return;
    const sheet = this.page.getByRole('dialog').last();
    if (!(await sheet.isVisible())) return;
    this.doing = ['close', 'the sheet of the phone'];
    const closes = new RegExp(`^${this.words.shell.panels.close('').trim()} `);
    await sheet.getByRole('button', { name: closes }).first().tap();
    await sheet.waitFor({ state: 'hidden' });
  }

  /** A folded group of the properties; gives what is inside. */
  async section(title: string): Promise<Locator> {
    this.doing = ['unfold', title];
    const heading = this.page.getByRole('heading', { name: title, exact: true }).last();
    const group = this.page.getByRole('group').filter({ has: heading }).last();
    await heading.scrollIntoViewIfNeeded();
    if (!(await group.evaluate((el) => el instanceof HTMLDetailsElement && el.open))) await (this.isTouch ? heading.tap() : heading.click());
    await this.settle();
    return group;
  }

  steps(): Promise<void> {
    return this.open('steps');
  }

  async palette(...names: string[]): Promise<void> {
    const { palette } = this.words.shell.panels;
    await this.open('shapes');
    for (const name of names) await this.button(name, this.page.getByRole('region', { name: palette, exact: true }), { leaves: this.isTouch });
    await this.closeSheet();
  }

  /* ---------- the numbers with − and + ---------- */

  /** They have no field to write in: presses until the number reads what is wanted. */
  async turnTo(label: string, [less, more]: readonly [string, string], wanted: number): Promise<void> {
    const shown = this.page.getByRole('spinbutton', { name: label, exact: true });
    for (let presses = 0; presses < TURNS_MAX; presses++) {
      const now = Number.parseInt((await shown.getAttribute('aria-valuetext')) ?? '', 10);
      if (now === wanted) return;
      await this.button(now > wanted ? less : more);
    }
    throw new Trouble({ what: `${label} does not get to the number`, expected: String(wanted), got: (await shown.getAttribute('aria-valuetext')) ?? '' });
  }

  /** The time of a call of a measurement, which is changed under its row. */
  async takes(call: string, ms: number): Promise<void> {
    const { traces } = this.words.cases;
    const row = this.page.getByRole('button', { name: new RegExp(`^${traces.about(call, '')}`) });
    await this.press(row, call);
    await this.turnTo(traces.pull(call), [traces.less(call), traces.more(call)], ms);
    await this.press(row, call);
  }

  /* ---------- the player ---------- */

  /** The dock while something plays. */
  player(): Locator {
    return this.page.getByRole('group', { name: this.words.play.controls, exact: true });
  }

  /** Starts to play, and chooses how. */
  async play(mode: PlayMode): Promise<void> {
    const { actions } = this.words.isles;
    if (!(await this.player().isVisible())) {
      await this.closeSheet();
      await this.button(actions.play, this.page, { leaves: true });
    }
    await this.button(actions[mode], this.player());
  }

  /** What plays: in the page when it can be touched, and in a frame when not. */
  private async stage(): Promise<Locator> {
    const { play, canvas } = this.words;
    const touched = this.page.getByRole('group', { name: play.stage.label, exact: true });
    const framed = this.page.getByTitle(canvas.player.frame(''));
    this.doing = ['see', 'the drawing of the player'];
    await touched.or(framed).first().waitFor();
    return (await touched.count()) > 0 ? touched.locator('svg').first() : framed.contentFrame().locator('svg').first();
  }

  async onStage(text: string | RegExp): Promise<Locator> {
    return (await this.stage()).locator('text').filter({ hasText: text, visible: true }).first();
  }

  async pressOnStage(text: string): Promise<void> {
    const box = await (await this.onStage(text)).boundingBox();
    this.doing = ['press in the player', text];
    if (!box) throw new Trouble({ what: 'a piece of the player has no place', expected: text, got: 'nothing' });
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await (this.isTouch ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y));
  }

  /** Opens the player and looks for what must come, in the drawing of what plays. */
  async watch(mode: PlayMode, ...comes: (string | RegExp)[]): Promise<void> {
    await this.play(mode);
    await (await this.stage()).waitFor();
    for (const text of comes) {
      this.doing = ['see while it plays', String(text)];
      await (await this.onStage(text)).waitFor({ timeout: PLAY_MS });
    }
  }

  private async clock(): Promise<number> {
    return Number(await this.player().getByRole('slider', { name: this.words.play.time, exact: true }).inputValue());
  }

  /** The camera ends nearer to a piece than it begins. */
  async comesNearer(text: string): Promise<void> {
    await this.button(this.words.play.pause, this.player());
    const time = this.player().getByRole('slider', { name: this.words.play.time, exact: true });
    const width = async (): Promise<number> => (await (await this.onStage(text)).boundingBox())?.width ?? 0;
    const last = (await time.getAttribute('max')) ?? '';
    const isNearer = (before: number, now: number): boolean => now >= before * 1.2;
    /* On a busy computer the picture gets to the instant some frames later: it is looked at until it is there. */
    const end = performance.now() + FIND_MS;
    for (;;) {
      await time.fill('0');
      await this.page.waitForTimeout(200);
      const before = await width();
      await time.fill(last);
      let now = await width();
      for (let look = 0; look < 12 && !isNearer(before, now); look++) {
        await this.page.waitForTimeout(50);
        now = await width();
      }
      if (isNearer(before, now)) return;
      if (performance.now() > end) throw new Trouble({ what: 'the camera does not come nearer', expected: `«${text}» wider than ${before.toFixed()} px`, got: `${now.toFixed()} px` });
    }
  }

  /** The time goes on, stops with the pause and goes on again. */
  async pauses(): Promise<void> {
    const { pause, play } = this.words.play;
    const goesOn = async (isWanted: boolean, when: string): Promise<void> => {
      const before = await this.clock();
      await this.page.waitForTimeout(150);
      const after = await this.clock();
      if ((after !== before) !== isWanted) throw new Trouble({ what: `the time is wrong ${when}`, expected: isWanted ? 'it goes on' : 'it stands still', got: `from ${before} to ${after} ms` });
    };
    await goesOn(true, 'when it opens');
    await this.button(pause, this.player());
    await goesOn(false, 'after the pause');
    await this.button(play, this.player());
    await goesOn(true, 'after the pause ends');
  }

  /** Measures the player and closes it. */
  async leave(): Promise<void> {
    this.problems.push(...(await measured(this.page.locator('body'), 'panels', this.isTouch)));
    await this.page.keyboard.press('Escape');
    const { player } = this.words.canvas;
    const isClosed = await this.player().waitFor({ state: 'hidden', timeout: ESCAPE_MS }).then(() => true, () => false);
    if (!isClosed) {
      this.problems.push({ what: 'Escape does not close the player', expected: 'the player closes', got: 'it stays open' });
      await this.button(player.closeLabel, this.player(), { leaves: true });
    }
    this.doing = ['close', 'the player'];
    await this.player().waitFor({ state: 'hidden' });
    await this.keepsFocus('closing the player', 'Escape');
  }

  /* ---------- what a person would see wrong ---------- */

  /** Measures the panel that is open, and after it the drawing. */
  async look(): Promise<void> {
    this.doing = ['measure', 'the screen'];
    this.problems.push(...(await measured(this.page.locator('body'), 'panels', this.isTouch)));
    await this.closeSheet();
    this.problems.push(...(await measured(this.drawing().locator('svg').first(), 'drawing')));
  }

  /** While something is chosen the dock of a phone has its actions and no undo; with a panel open it has the undo. */
  private async freeDock(): Promise<void> {
    if (!this.isTouch) return;
    const unselect = this.page.getByRole('button', { name: this.words.isleSelection.unselect, exact: true });
    if (await unselect.isVisible()) await this.press(unselect, this.words.isleSelection.unselect, { leaves: true });
  }

  /** A person who presses the same button many times does not wait until it stops moving. */
  private async pressAgain(button: Locator, times: number): Promise<void> {
    const box = times > 1 ? await button.boundingBox() : null;
    if (!box) return this.isTouch ? button.tap() : button.click();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await (this.isTouch ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y));
  }

  /** Back to the empty file, and forward again to what there was. */
  async undoAll(): Promise<void> {
    const { undo: undoName, redo: redoName } = this.words.isles.actions;
    const made = this.text();
    for (const [name, wanted, way] of [[undoName, this.empty, 'undo'], [redoName, made, 'redo']] as const) {
      const button = this.page.getByRole('button', { name, exact: true });
      await this.freeDock();
      this.doing = [way, this.file];
      for (let presses = 1; await button.isEnabled(); presses++) {
        if (presses > UNDO_MAX) throw new Trouble({ what: `${way} has no end`, expected: `${UNDO_MAX} presses at most`, got: `${presses} presses` });
        await this.pressAgain(button, presses);
        await this.settle();
        await this.freeDock();
        this.doing = [way, this.file];
      }
      const end = performance.now() + SAVE_MS;
      while (this.text() !== wanted && performance.now() < end) await this.page.waitForTimeout(60);
      if (this.text() !== wanted) throw new Trouble({ what: `${way} does not give back the file`, expected: wanted, got: this.text() });
    }
  }
}
