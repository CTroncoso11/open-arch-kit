import type { Locator } from 'playwright';
import { exportDiagram, exportPages } from '../../../src/api.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { asMismatch, measured, Trouble, type Person } from './person.js';

/* The page that a person exports and gives to others, with nothing of the editor around it. */

export interface ExportedPage {
  name: string;
  /** Writes it in `dir`, and gives its path. */
  write(dir: string, lang: Lang): Promise<string>;
  use(person: Person): Promise<void>;
}

const STEP_MS = 400;
/** Longer than two presses take in a busy computer: the second one has to find the first still playing. */
const LONG_MS = 4000;
const END_MS = 8000;
/** After the end, what would run twice has already begun. */
const TWICE_MS = STEP_MS + 300;

const NODES: JsonObject[] = [{ id: 'kiosko', title: 'Kiosko' }, { id: 'motor', title: 'Motor' }];
const EDGES: JsonObject[] = [{ from: 'kiosko', to: 'motor' }];
const writes = (on: string, text: string, overMs: number): JsonObject => ({ do: 'write', on, part: 'title', text, overMs });

/** `kiosko` changes the name of `motor`, and the other way round. `firstMs`: what the tap on `kiosko` lasts. */
const tapped = (lang: Lang, firstMs: number): JsonObject => ({
  type: 'architecture',
  format: 3,
  lang,
  nodes: NODES,
  edges: EDGES,
  taps: [
    { on: 'kiosko', hint: 'hand', actions: [writes('motor', 'Uno', firstMs)] },
    { on: 'motor', actions: [writes('kiosko', 'Dos', STEP_MS)] },
  ],
});

const answers = (status: number): JsonObject[] => [
  { ids: ['kiosko', 'motor'], actions: [{ do: 'send', packet: 'pedido', path: ['kiosko', 'motor'], overMs: STEP_MS }] },
  { ids: ['motor'], actions: [{ do: 'send', packet: `r${status}`, path: ['motor', 'kiosko'], overMs: STEP_MS }] },
];
const withCases = (lang: Lang): JsonObject => ({
  type: 'architecture',
  format: 3,
  lang,
  packets: { pedido: { label: 'pedido' }, r201: { label: '201' }, r402: { label: '402' } },
  nodes: NODES,
  edges: EDGES,
  scenarios: [
    { id: 'normal', title: 'Compra normal', expect: 201, steps: answers(201) },
    { id: 'sin-fondos', title: 'Sin fondos', expect: 201, steps: answers(402) },
  ],
});

const withParts = (lang: Lang): JsonObject => ({
  ...tapped(lang, STEP_MS),
  datasets: { pedidos: { columns: [{ name: 'id', type: 'number' }, { name: 'producto', type: 'text' }], rows: [[1, 'Zapatillas'], [2, 'Polera']] } },
  nodes: [{ ...NODES[0], meter: 'cpu', value: 72 }, { ...NODES[1], table: 'pedidos' }],
});

async function htmlOf(input: JsonObject, dir: string): Promise<string> {
  const { files } = await exportDiagram(input, dir, 'page', ['html']);
  return files.html ?? '';
}

/* ---------- what a person does in it ---------- */

const piece = (person: Person, name: string): Locator => person.page.getByRole('button', { name: person.words.play.stage.tap(name), exact: true });
const status = (person: Person): Locator => person.page.getByRole('status').filter({ visible: true });

const says = (person: Person, text: string): Promise<void> => person.finds(status(person).filter({ hasText: text }), text, END_MS);
const shows = (person: Person, text: string): Promise<void> => person.finds(person.page.locator('text').filter({ hasText: text, visible: true }), text, END_MS);

/** Counts what plays: each time brings a new drawing. The icons of the controls have no texts. */
const countPlays = (person: Person): Promise<void> =>
  person.page.evaluate(() => {
    document.documentElement.dataset.plays = '0';
    new MutationObserver((records) => {
      const drawings = records.flatMap(({ addedNodes }) => [...addedNodes]).filter((node) => node instanceof SVGSVGElement && node.querySelector('text') !== null);
      document.documentElement.dataset.plays = String(Number(document.documentElement.dataset.plays) + drawings.length);
    }).observe(document.body, { childList: true, subtree: true });
  });

async function played(person: Person, wanted: number, when: string): Promise<void> {
  const got = Number(await person.page.evaluate(() => document.documentElement.dataset.plays));
  if (got !== wanted) throw new Trouble({ what: `what a tap starts does not run once ${when}`, expected: `${wanted} in all`, got: `${got}` });
}

async function look(person: Person): Promise<void> {
  person.problems.push(...(await measured(person.page.locator('body'), 'panels', person.isTouch)));
  for (const svg of await person.page.locator('svg:has(text)').filter({ visible: true }).all()) person.problems.push(...(await measured(svg, 'drawing')).map(asMismatch));
}

export const EXPORTED: readonly ExportedPage[] = [
  {
    name: 'page-taps',
    write: (dir, lang) => htmlOf(tapped(lang, LONG_MS), dir),
    async use(person) {
      const { waiting } = person.words.play.stage;
      await look(person);
      await countPlays(person);
      await person.press(piece(person, 'Kiosko'), 'Kiosko');
      await person.press(piece(person, 'Motor'), 'Motor');
      await person.press(piece(person, 'Motor'), 'Motor');
      await says(person, waiting('Motor'));
      await played(person, 1, 'while another plays');
      await shows(person, 'Dos');
      await shows(person, 'Uno');
      await person.page.waitForTimeout(TWICE_MS);
      await played(person, 2, 'after it waits');
      await look(person);
    },
  },
  {
    name: 'page-pause',
    write: (dir, lang) => htmlOf(tapped(lang, LONG_MS), dir),
    async use(person) {
      const { pause, play, stage } = person.words.play;
      await countPlays(person);
      await person.press(piece(person, 'Kiosko'), 'Kiosko');
      await person.press(piece(person, 'Motor'), 'Motor');
      await person.button(pause);
      await person.page.waitForTimeout(LONG_MS + TWICE_MS);
      await played(person, 1, 'in a pause');
      await says(person, stage.waiting('Motor'));
      await person.button(play);
      await shows(person, 'Dos');
      await person.page.waitForTimeout(TWICE_MS);
      await played(person, 2, 'after a pause');
      await person.button(stage.reset);
      await shows(person, 'Kiosko');
    },
  },
  {
    name: 'page-cases',
    write: (dir, lang) => htmlOf(withCases(lang), dir),
    async use(person) {
      const { stage } = person.words.play;
      await look(person);
      if (person.isTouch) await person.choose(stage.pickCase, 'Compra normal');
      else await person.button('Compra normal');
      await says(person, `${stage.expected}: ${stage.result('201', '201')}`);
      await person.button(stage.all);
      await says(person, stage.summary(1, 2));
      await says(person, `${stage.notExpected}: ${stage.result('402', '201')}`);
      await look(person);
    },
  },
  {
    name: 'page-tabs',
    async write(dir, lang) {
      const pages = [{ id: 'uno', name: 'Partes', diagram: withParts(lang) }, { id: 'dos', name: 'Toques', diagram: tapped(lang, STEP_MS) }];
      const { files } = await exportPages({ type: 'pages', pages }, '.', dir, 'pages', ['html']);
      return files.html ?? '';
    },
    async use(person) {
      for (const text of ['cpu', '72', 'Zapatillas', 'Polera']) await shows(person, text);
      await look(person);
      await person.role('tab', 'Toques');
      if ((await person.page.locator('text').filter({ hasText: 'Zapatillas', visible: true }).count()) > 0) throw new Trouble({ what: 'a page of the document stays under another one', expected: 'only the chosen page', got: 'the first page too' });
      await look(person);
      await person.press(piece(person, 'Kiosko').filter({ visible: true }), 'Kiosko');
      await shows(person, 'Uno');
      await person.role('tab', 'Partes');
      await shows(person, 'Zapatillas');
      await shows(person, 'Motor');
    },
  },
];
