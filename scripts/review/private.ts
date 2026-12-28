import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync, inflateSync, unzipSync } from 'node:zlib';
import type { Browser, BrowserContext, Page } from 'playwright';
import { exportDiagram, exportPages, type RenderFormat } from '../../src/api.js';
import { closeBrowser } from '../../src/browser.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { readBody } from '../../src/model/data/body/index.js';
import { BODY_FORMATS, type Body } from 'oak-format/engine/model/data/types.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesInput } from 'oak-format/engine/types.js';
import { coveredText, nodeText, shownTable, treeRows } from '../../web/src/components/bodies/body-view.js';
import { inside, MIME, ROOT } from '../browser-lab.js';
import { casesFrom, documentOf, DOCUMENT_TYPES, openBrowser, openServer, partOf, randomOf, savedCases, type Mismatch, type Random, type Review, type ReviewCheck } from './lib.js';

/*
 * Words that say what must happen with them, so a file is its own list of what to look for:
 * S3CRET and 48151623NN never leave the file, BODY leaves it only in the window of a body, STAY is in the still drawing, and
 * COMESTEP, COMETAP and COMECASE are seen when the animation, the taps and the cases play.
 */
const SECRET = 'S3CRET';
const SECRET_NUMBER = 4_815_162_300;
const PRIVATE = /S3CRET[\w-]*|4\D{0,7}815\D{0,7}162\D{0,7}3\d\d/;
const HIDDEN = new RegExp(`${PRIVATE.source}|BODY[\\w-]*`);
const wordsLike = (kind: string, text: string): string[] => [...new Set(text.match(new RegExp(`${kind}[\\w-]*`, 'g')))];

/** The same file with other private values, of another length. */
const withOtherSecrets = (text: string): string => text.replace(/S3CRET([\w-]*)/g, 'OtherAndLonger$1z').replace(/48151623(\d\d)/g, '7390$1');
/** For the files that are exported, where a body has nothing to do. */
const withOtherHidden = (text: string): string => withOtherSecrets(text).replace(/BODY([\w-]*)/g, 'Text$1');

/* ---------- what a file has inside ---------- */

const BASE64 = /[A-Za-z0-9+/_-]{16,}={0,2}/g;
const DEPTH = 3;

function unpacked(bytes: Buffer): Buffer | undefined {
  for (const open of [unzipSync, inflateSync]) {
    try {
      return open(bytes);
    } catch {
      continue;
    }
  }
  return undefined;
}

const isPacked = (bytes: Buffer): boolean => (bytes[0] === 0x1f && bytes[1] === 0x8b) || (bytes[0] === 0x78 && ((0x78 << 8) + (bytes[1] ?? 0)) % 31 === 0);
const codePoint = (digits: string, radix: number): string => {
  const code = Number.parseInt(digits, radix);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
};

/** Without the escapes of JSON, XML and addresses. */
const unescaped = (text: string): string =>
  text
    .replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, ...digits: (string | undefined)[]) => codePoint(digits.slice(0, 3).find((found) => found !== undefined) ?? '', 16))
    .replace(/&#x([0-9a-f]+);/gi, (_, digits: string) => codePoint(digits, 16))
    .replace(/&#(\d+);/g, (_, digits: string) => codePoint(digits, 10))
    .replace(/(?:%[0-9a-f]{2})+/gi, (run) => Buffer.from(run.replaceAll('%', ''), 'hex').toString('utf8'));

/** The texts of a file and of what is encoded or compressed inside it. */
function* textsIn(bytes: Buffer, depth = 0): Generator<string> {
  const raw = bytes.toString('latin1');
  yield raw;
  yield raw.replaceAll('\0', '');
  yield unescaped(raw);
  if (depth === DEPTH) return;
  if (raw.startsWith('\x89PNG')) {
    for (let at = 8; at + 8 < bytes.length; at += bytes.readUInt32BE(at) + 12) {
      if (/IDAT|IEND|IHDR/.test(raw.slice(at + 4, at + 8))) continue;
      const data = bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at));
      for (let from = data.indexOf(0x78); from >= 0; from = data.indexOf(0x78, from + 1)) {
        const open = isPacked(data.subarray(from)) ? unpacked(data.subarray(from)) : undefined;
        if (open) yield* textsIn(open, depth + 1);
      }
    }
    return;
  }
  for (const { index, 0: mark } of raw.matchAll(/stream\r?\n/g)) {
    const open = isPacked(bytes.subarray(index + mark.length)) ? unpacked(bytes.subarray(index + mark.length, raw.indexOf('endstream', index + mark.length))) : undefined;
    if (open) yield* textsIn(open, depth + 1);
  }
  for (const [run] of raw.matchAll(BASE64)) {
    const read = Buffer.from(run, 'base64');
    const open = isPacked(read) ? unpacked(read) : undefined;
    yield* textsIn(open ?? read, depth + 1);
  }
}

function hiddenIn(bytes: Buffer): string | undefined {
  for (const text of textsIn(bytes)) {
    const found = HIDDEN.exec(text);
    if (found) return `${found[0]} in …${text.slice(Math.max(0, found.index - 80), found.index + 60)}…`;
  }
  return undefined;
}

/* ---------- exports ---------- */

interface Made {
  kind: string;
  path: string;
  bytes: Buffer;
}

let made = 0;

async function exported(folder: string, doc: unknown, formats: readonly RenderFormat[]): Promise<Made[]> {
  const dir = join(folder, String(++made));
  const listed = (files: Partial<Record<string, string>>): [string, string][] => Object.entries(files).flatMap(([kind, path]): [string, string][] => (path === undefined ? [] : [[kind, path]]));
  const files = isPagesInput(doc)
    ? await exportPages(doc, dir, dir, 'x', formats).then(({ pages, files: whole }) => [...pages.flatMap((page) => listed(page.files)), ...listed(whole)])
    : listed((await exportDiagram(doc, dir, 'x', formats)).files);
  return files.map(([kind, path]) => ({ kind, path, bytes: readFileSync(path) }));
}

/** A PDF says when it was made. */
const undated = ({ kind, bytes }: Made): string => (kind === 'pdf' ? bytes.toString('latin1').replace(/\/(?:CreationDate|ModDate) ?\([^)]*\)|\/ID ?\[[^\]]*\]/g, '') : bytes.toString('latin1'));

const missing = (words: readonly string[], text: string): string[] => words.filter((word) => !text.includes(word));
const unseen = (where: string, words: readonly string[], got: string): Mismatch | undefined => (words.length > 0 ? { what: `what the author shows is not seen in ${where}`, expected: words.join(', '), got } : undefined);

/** `other`: the same diagram with other private values. */
function filesProblem(files: readonly Made[], others: readonly Made[], source: string): Mismatch | undefined {
  for (const file of files) {
    const found = hiddenIn(file.bytes);
    if (found) return { what: `a private value is in the ${file.kind}`, expected: 'nothing private', got: found };
  }
  const still = files.filter(({ kind }) => kind === 'svg').map(({ bytes }) => bytes.toString('utf8')).join('\n');
  const moving = files.filter(({ kind }) => kind === 'svg-animated').map(({ bytes }) => bytes.toString('utf8')).join('\n');
  const lost = (still && unseen('the svg', missing(wordsLike('STAY', source), still), 'they are not there')) || (moving && unseen('the svg-animated', missing(wordsLike('COMESTEP', source), moving), 'they are not there'));
  if (lost) return lost;
  for (const [i, file] of files.entries()) {
    const [own, other] = [undated(file), others[i] ? undated(others[i]) : ''];
    if (own !== other) return { what: `another private value changes the ${file.kind}`, ...partOf(own, other) };
  }
  return undefined;
}

/* ---------- a person in the page ---------- */

const RUNS = '__runs';
const PAYLOADS = [
  `<img src=x onerror="${RUNS}++">`,
  `</script><script>${RUNS}++</script>`,
  `</style></title><svg onload="${RUNS}++"><script>${RUNS}++</script></svg>`,
  `]]><script xmlns="http://www.w3.org/1999/xhtml">${RUNS}++</script><![CDATA[`,
  `" onload="${RUNS}++" onfocus="${RUNS}++" autofocus tabindex="0" x="`,
  `' onmouseover='${RUNS}++' onload='${RUNS}++' x='`,
  `--><iframe srcdoc="<script>parent.${RUNS}++</script>"></iframe>`,
  `<a href="javascript:${RUNS}++">x</a>`,
  `&lt;img src=x onerror=${RUNS}++&gt;`,
] as const;

interface Seen {
  /** Everything that the drawing and its bar had at some moment. */
  words: string[];
  secret: string;
  runs: number;
  /** Elements that a text made. */
  foreign: string[];
}

/** Plain JS: the names that tsx keeps in functions do not exist in a page. */
const WATCH = `
window.${RUNS} = 0;
window.__words = new Set();
window.__secret = '';
window.__look = () => {
  const roots = [document, ...[...document.querySelectorAll('*')].flatMap((el) => el.shadowRoot ?? [])];
  const shown = roots.flatMap((root) => [...root.querySelectorAll('svg, .oak-play, .oak-legend, dialog')]).map((el) => el.outerHTML).join('\\n');
  for (const [word] of shown.matchAll(/(?:STAY|COME|BODY)[\\w-]*/g)) window.__words.add(word);
  window.__secret ||= new RegExp(${JSON.stringify(PRIVATE.source)}).exec(shown)?.[0] ?? '';
};
window.__foreign = () => [document, ...[...document.querySelectorAll('*')].flatMap((el) => el.shadowRoot ?? [])]
  .flatMap((root) => [...root.querySelectorAll('*')])
  .filter((el) => /^(img|iframe|object|embed)$/i.test(el.localName) || el.closest('svg')?.contains(el) && el.localName === 'script' || [...el.attributes].some(({ name, value }) => /^on/i.test(name) || /^\\s*javascript:/i.test(value)))
  .map((el) => el.outerHTML.slice(0, 200));
setInterval(() => { if (document.documentElement) window.__look(); }, 100);`;

class Person {
  private constructor(
    private readonly context: BrowserContext,
    public page: Page,
  ) {}

  static async of(browser: Browser): Promise<Person> {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
    await context.addInitScript(WATCH);
    return new Person(context, await context.newPage());
  }

  /** In a new page: a case that ended late may still use the one before. */
  async open(url: string): Promise<void> {
    await this.page.close();
    this.page = await this.context.newPage();
    await this.page.goto(url);
  }

  /** False when they are not all seen before the time ends. */
  waitFor(words: readonly string[], ms = 8000): Promise<boolean> {
    return this.page.waitForFunction(`${JSON.stringify(words)}.every((word) => window.__words.has(word))`, undefined, { timeout: ms }).then(
      () => true,
      () => false,
    );
  }

  async press(selector: string): Promise<void> {
    await this.page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).forEach((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true })))`);
  }

  async seen(): Promise<Seen> {
    return this.page.evaluate(`(async () => { await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 30))); window.__look(); return { words: [...window.__words], secret: window.__secret, runs: window.${RUNS}, foreign: window.__foreign() }; })()`);
  }

  /** Touches every piece, plays every case and moves the hour, in each page of the file. */
  async play(path: string, source: string): Promise<Mismatch | undefined> {
    await this.open(pathToFileURL(path).href);
    const tabs = await this.page.locator('.oak-tabs button').count();
    for (let tab = 0; tab < Math.max(1, tabs); tab++) {
      if (tabs > 0) await this.press(`.oak-tabs button:nth-child(${tab + 1})`);
      const sheet = tabs > 0 ? '.oak-panel.on ' : '';
      const has = async (selector: string): Promise<boolean> => (await this.page.locator(`${sheet}${selector}`).count()) > 0;
      if (await has('.oak-play')) await this.page.waitForSelector(`${sheet}.oak-play > *`, { state: 'attached' });
      await this.seen();
      const isLast = tab >= tabs - 1;
      if (isLast) await this.waitFor(wordsLike('COMESTEP', source));
      const ids = await this.page.locator(`${sheet}[data-oak-tap]`).evaluateAll((list) => list.map((el) => el.getAttribute('data-oak-tap') ?? ''));
      for (const id of ids) await this.press(`${sheet}[data-oak-tap=${JSON.stringify(id)}]`);
      if (isLast) await this.waitFor(wordsLike('COMETAP', source));
      const cases = await this.page.locator(`${sheet}.oak-play-tab`).count();
      for (let i = 0; i < cases; i++) {
        await this.press(`${sheet}.oak-play-row[role=group] .oak-play-tab:nth-of-type(${i + 1})`);
        await this.seen();
      }
      if (await has('input[type=range]')) {
        await this.page.evaluate(`document.querySelectorAll('input[type=range]').forEach((el) => { el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); })`);
        await this.seen();
      }
    }
    const wanted = wordsLike('(?:STAY|COME)', source);
    const isWhole = await this.waitFor(wanted, 2000);
    const { words, secret } = await this.seen();
    if (secret) return { what: 'a private value is seen in the page that plays', expected: 'nothing private', got: secret };
    return isWhole ? undefined : unseen('the page that plays', wanted.filter((word) => !words.includes(word)), `only ${words.join(', ')}`);
  }

  /** A file with code in its texts, that must stay a text. */
  async codeProblem(kind: string): Promise<Mismatch | undefined> {
    const { runs, foreign } = await this.seen();
    if (runs > 0) return { what: `the code of a text runs in the ${kind}`, expected: '0 runs', got: `${runs} runs` };
    return foreign.length > 0 ? { what: `a text makes elements in the ${kind}`, expected: 'only text', got: foreign.join('\n') } : undefined;
  }
}

/* ---------- files with a private value in each place ---------- */

const PRIVATE_NAMES = ['correo', 'password', 'user_token', 'Tarjeta', 'secretKey', 'clave', 'RUT', 'cvv'] as const;

/** A file that is being made, with what each of its pieces brings. */
class Draft {
  readonly nodes: JsonObject[] = [{ id: 'api', title: 'API' }, { id: 'base', title: 'Base' }];
  readonly edges: JsonObject[] = [{ from: 'api', to: 'base' }];
  readonly shapes: JsonObject[] = [];
  readonly packets: JsonObject = {};
  readonly bodies: JsonObject = {};
  readonly datasets: JsonObject = {};
  readonly taps: JsonObject[] = [];
  readonly scenarios: JsonObject[] = [];
  readonly steps: JsonObject[] = [];
  heat: JsonObject | undefined;
  private count = 0;

  constructor(
    readonly random: Random,
    /** The other values of what no word can mark: yes and no. */
    private readonly isOther: boolean,
  ) {}

  next = (): number => ++this.count;
  secret = (): string => `${SECRET}${this.next()}`;
  number = (): number => SECRET_NUMBER + this.next();
  flag = (): boolean => this.random.chance(0.5) !== this.isOther;
  stay = (): string => `STAY${this.next()}`;
  name = (): string => this.random.pick(PRIVATE_NAMES);
  value = (): string | number | boolean => this.random.pick([this.secret, this.number, this.flag])();

  /** Plays the actions in a step, a tap or a case. `make` gets a maker of words that are seen when they play. */
  plays(make: (come: () => string) => JsonObject[]): void {
    const where = this.random.pick(['STEP', 'TAP', 'CASE'] as const);
    const actions = make(() => `COME${where}${this.next()}`);
    if (where === 'STEP') this.steps.push({ actions });
    else if (where === 'CASE') this.scenarios.push({ id: `caso${this.next()}`, steps: [{ actions }] });
    else {
      const id = `toca${this.next()}`;
      this.nodes.push({ id, title: 'Toca' });
      this.taps.push({ on: id, actions });
    }
  }

  document(): JsonObject {
    const filled = (key: string, value: JsonObject | JsonObject[]): JsonObject => (Object.keys(value).length > 0 ? { [key]: value } : {});
    const { nodes, edges, shapes, packets, bodies, datasets, taps, scenarios, steps, heat } = this;
    return {
      type: 'architecture', format: 3, legend: false, nodes, edges,
      ...filled('shapes', shapes), ...filled('packets', packets), ...filled('bodies', bodies), ...filled('datasets', datasets), ...filled('taps', taps), ...filled('scenarios', scenarios),
      ...(heat ? { heat } : {}), ...(steps.length > 0 ? { animate: { preset: 'scene', steps } } : {}),
    };
  }
}

const SEND: JsonObject = { do: 'send', path: ['api', 'base'], overMs: 150 };

interface ColumnOptions {
  name?: string;
  type?: 'text' | 'number' | 'bool';
  at?: number;
  /** A private cell more, that says nothing by itself. */
  cell?: string;
}

/** A table that shows one column, next to a private one that nothing shows. */
function hiddenColumn(draft: Draft, { name = draft.name(), type = draft.random.pick(['text', 'number', 'bool'] as const), at = draft.random.between(1, 2), cell }: ColumnOptions = {}): string {
  const { random, secret, number, flag, stay, next } = draft;
  const id = `datos${next()}`;
  const hidden = (): Json => ({ text: secret, number, bool: flag })[type]();
  const withHidden = <T>(others: readonly T[], value: T): T[] => (at === 0 ? [value, ...others.slice(1)] : others.toSpliced(at, 0, value));
  const row = (key: number, shown: string, value: Json): Json[] => withHidden<Json>([key, shown], value);
  const columns = withHidden([{ name: 'id', type: 'number' }, { name: 'nombre', type: 'text' }], { name, type });
  const rows = [row(1, stay(), hidden()), row(2, stay(), hidden()), ...(cell === undefined ? [] : [row(3, stay(), cell)])];
  const keyOf = (index: number): Json => rows[index]?.[0] ?? null;
  draft.datasets[id] = { columns, rows };
  draft.nodes.push({ id: `tabla${next()}`, title: 'Tabla', table: id, show: ['nombre'] });
  draft.plays((come) =>
    random.pick<() => JsonObject[]>([
      () => [{ do: 'insert', data: id, row: row(8, come(), hidden()) }],
      () => [{ do: 'update', data: id, key: keyOf(0), cells: { nombre: come(), ...(at === 0 ? {} : { [name]: hidden() }) } }],
      (): JsonObject[] => [{ do: 'delete', data: id, key: keyOf(0) }, { do: 'insert', data: id, row: row(9, come(), hidden()) }],
      () => [{ do: 'select', data: id, where: { [name]: rows[1]?.[at] ?? null } }],
    ])(),
  );
  return id;
}

function packet(draft: Draft, field: () => JsonObject, more: JsonObject = {}): string {
  const id = `p${draft.next()}`;
  draft.packets[id] = { label: 'POST /pedidos', open: draft.random.pick(['arrive', 'always']), fields: [field(), { name: 'ciudad', value: 'Lima' }], ...more };
  return id;
}

const PIECES: Record<string, (draft: Draft) => void> = {
  'private-field': (draft) => {
    const id = packet(draft, () => ({ name: 'pin', value: draft.value(), private: true }));
    draft.plays(() => [{ ...SEND, packet: id }]);
  },
  'field-with-a-private-name': (draft) => {
    const id = packet(draft, () => ({ name: draft.name(), value: draft.value() }), { headers: draft.random.chance(0.5) });
    draft.plays((come) => [{ ...SEND, packet: id, then: [{ do: 'data', packet: id, fields: { ciudad: come(), [draft.name()]: draft.value() } }] }]);
  },
  'field-that-comes-back': (draft) => {
    const id = packet(draft, () => ({ name: 'pin', value: draft.secret(), private: true }), { open: 'always' });
    const data = (value: Json, then?: JsonObject): JsonObject => ({ do: 'data', packet: id, fields: { pin: value }, ...(then ? { then: [then] } : {}) });
    draft.plays(() => [{ ...SEND, packet: id, then: [data(draft.value()), data(null), data(draft.value(), { ...SEND, packet: id })] }]);
  },
  'hidden-column': (draft) => void hiddenColumn(draft),
  'hidden-key': (draft) => void hiddenColumn(draft, { at: 0, type: draft.random.pick(['text', 'number']) }),
  'cell-like-a-title': (draft) => void hiddenColumn(draft, { type: 'text', cell: 'API' }),
  'column-like-a-box': (draft) => {
    const name = draft.random.pick(['correo', 'clave', 'cvv']);
    draft.nodes.push({ id: name, title: name });
    hiddenColumn(draft, { name });
  },
  'column-like-a-definition': (draft) => {
    hiddenColumn(draft, { name: 'clave' });
    draft.packets.clave = { label: 'clave' };
    draft.bodies.clave = { format: 'text', text: 'BODY' };
    draft.datasets.clave = { columns: [{ name: 'correo', type: 'text' }], rows: [[draft.secret()]] };
  },
  'column-of-another-table': (draft) => {
    hiddenColumn(draft, { name: 'correo' });
    shownColumn(draft, 'correo');
  },
  'shown-column': (draft) => shownColumn(draft, draft.name()),
  'chart-of-the-table': (draft) => {
    const id = hiddenColumn(draft);
    draft.shapes.push({ id: `grafico${draft.next()}`, kind: 'chart', x: 0, y: 900, width: 360, height: 220, chart: 'bar', data: { from: id, by: 'nombre' } });
  },
  'table-that-nobody-uses': (draft) => {
    draft.datasets[`datos${draft.next()}`] = { columns: [{ name: 'id', type: 'number' }, { name: draft.name(), type: 'text' }], rows: [[1, draft.secret()]] };
    draft.plays(() => [{ ...SEND, packet: packet(draft, () => ({ name: 'n', value: 1 })) }]);
  },
  'data-of-a-case': (draft) => {
    draft.scenarios.push({ id: `caso${draft.next()}`, data: { [draft.name()]: draft.value(), stock: `COMECASE${draft.next()}` }, steps: [{ actions: [{ do: 'play', on: 'api', motion: 'latido', overMs: 100 }] }] });
  },
  bodies: (draft) => {
    const names = BODY_FORMATS.map((format) => {
      const name = `cuerpo${draft.next()}`;
      draft.bodies[name] = { format, text: `${draft.secret()} { "ciudad": "BODY${draft.next()}" } <a b="${draft.number()}">` };
      return name;
    });
    draft.edges.push({ from: 'base', to: 'api', body: draft.random.pick(names) });
    draft.nodes.push({ id: `rutas${draft.next()}`, title: 'Rutas', endpoints: names.slice(0, 3).map((body, i) => ({ id: `r${i}`, method: 'POST', path: '/x', body })) });
    const id = packet(draft, () => ({ name: 'n', value: 1 }), { headers: true, body: draft.random.pick(names) });
    draft.plays(() => [{ ...SEND, packet: id }]);
  },
  heat: (draft) => {
    const name = draft.name();
    const row = (id: number, on: string, hour: number): Json[] => [id, on, hour, id * 90, draft.secret()];
    draft.datasets.dia = { columns: [{ name: 'id', type: 'number' }, { name: 'servicio', type: 'text' }, { name: 'hora', type: 'number' }, { name: 'latency', type: 'number' }, { name, type: 'text' }], rows: [row(1, 'api', 9), row(2, 'base', 9), row(3, 'api', 13), row(4, 'base', 13)] };
    draft.heat = { metric: 'latency', data: 'dia', on: 'servicio', time: 'hora' };
  },
};

function shownColumn(draft: Draft, name: string): void {
  const id = `datos${draft.next()}`;
  draft.datasets[id] = { columns: [{ name: 'id', type: 'number' }, { name, type: 'text' }], rows: [[1, draft.stay()], [2, draft.stay()]] };
  draft.nodes.push({ id: `tabla${draft.next()}`, title: 'Tabla', table: id, show: ['id', name] });
  draft.plays((come) => [{ do: 'insert', data: id, row: [3, come()] }]);
}

const PLACES = Object.keys(PIECES);

type Plan = { places: string[]; seed: number; isPages: boolean };

function documentOfPlan({ places, seed, isPages }: Plan, isOther = false): JsonObject {
  const draft = new Draft(randomOf(seed, places.join()), isOther);
  for (const place of places) PIECES[place]?.(draft);
  const doc: JsonObject = { ...draft.document(), motions: { latido: { durationMs: 100, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.1 }] } } };
  if (!isPages) return doc;
  const { format, ...diagram } = doc;
  return { type: 'pages', format: format ?? 3, pages: [{ id: 'uno', name: 'Uno', diagram }] };
}

const isPlan = ({ places, seed, isPages }: Plan): boolean => Array.isArray(places) && places.length > 0 && places.every((place) => Object.hasOwn(PIECES, place)) && typeof seed === 'number' && typeof isPages === 'boolean';

const planOf = (random: Random, index: number): Plan => ({
  places: [...new Set([PLACES[index % PLACES.length] ?? 'heat', ...random.some(PLACES, 0.12)])],
  seed: random.below(1_000_000),
  isPages: random.chance(0.15),
});

/** The plan is not a file, so its fault says the file too. */
const withFile = (mismatch: Mismatch | undefined, doc: unknown): Mismatch | undefined => mismatch && { ...mismatch, got: `${mismatch.got}\nthe file:\n${toOak(doc)}` };

/* ---------- the window of a body ---------- */

type Tree = { [name: string]: Json };

const TREE_FORMATS = ['json', 'yaml', 'xml'] as const;
type TreeCase = { format: (typeof TREE_FORMATS)[number]; tree: Tree };

const isSecretName = (name: string): boolean => PRIVATE_NAMES.some((known) => known === name);

function treeOf(random: Random, depth: number, isHidden = false): Tree {
  const names = [...random.some(PRIVATE_NAMES, 0.25), ...random.some(['ciudad', 'pais', 'compass', 'nota', 'rutas_x'], 0.5)];
  const value = (hidden: boolean): Json => {
    const kind = random.below(depth > 0 ? 5 : 2);
    if (kind === 3) return treeOf(random, depth - 1, hidden);
    if (kind === 4) return Array.from({ length: random.between(1, 3) }, () => value(hidden));
    return hidden ? random.pick([`${SECRET}${random.below(99)}`, SECRET_NUMBER + random.below(99), `${SECRET} con: "todo" & <más>`]) : random.pick([`BODY${random.below(99)}`, 12, `BODY${random.below(99)} a, b`]);
  };
  return Object.fromEntries((names.length > 0 ? names : ['clave']).map((name) => [name, value(isHidden || isSecretName(name))]));
}

/** What is private is under a private name, and what is not is outside of all of them. */
function isRightTree(value: Json, isHidden = false): boolean {
  if (Array.isArray(value)) return value.length > 0 && value.every((item) => isRightTree(item, isHidden));
  if (isObject(value)) return Object.keys(value).length > 0 && Object.entries(value).every(([name, item]) => name !== '' && !/^\d|[^\w]/.test(name) && isRightTree(item, isHidden || isSecretName(name)));
  const text = String(value);
  return isHidden ? !text.includes('BODY') : !text.includes(SECRET) && !text.includes(String(SECRET_NUMBER).slice(0, 8));
}

const xmlText = (value: Json): string => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** A leaf goes in an attribute or in an element of its own, one yes and one no. */
function xmlOf(name: string, value: Json, place = 0): string {
  if (Array.isArray(value)) return `<${name}>${value.map((item, i) => xmlOf('item', item, i)).join('')}</${name}>`;
  if (!isObject(value)) return place % 2 === 0 ? `<${name}>${xmlText(value)}</${name}>` : `<${name} valor="${xmlText(value)}"/>`;
  const entries = Object.entries(value);
  const isAttribute = ([, item]: [string, Json], i: number): boolean => i % 2 === 0 && !isObject(item) && !Array.isArray(item);
  const attributes = entries.filter(isAttribute).map(([key, item]) => ` ${key}="${xmlText(item)}"`);
  return `<${name}${attributes.join('')}>${entries.map((entry, i) => (isAttribute(entry, i) ? '' : xmlOf(entry[0], entry[1], i))).join('\n')}</${name}>`;
}

function yamlOf(value: Json, indent: string): string {
  const child = (item: Json): string => (Array.isArray(item) || isObject(item) ? `\n${yamlOf(item, `${indent}  `)}` : ` ${typeof item === 'string' && /[:"&<,]/.test(item) ? JSON.stringify(item) : String(item)}`);
  if (Array.isArray(value)) return value.map((item) => `${indent}-${child(item)}`).join('\n');
  return isObject(value) ? Object.entries(value).map(([name, item]) => `${indent}${name}:${child(item)}`).join('\n') : `${indent}${String(value)}`;
}

const bodyOfTree = ({ format, tree }: TreeCase): Body => ({ format, text: { json: () => JSON.stringify(tree, null, 2), yaml: () => yamlOf(tree, ''), xml: () => xmlOf('pedido', tree) }[format]() });

/** All that the window of a body shows before a person asks for what is private. */
function windowOf(body: Body): Record<string, string> {
  const view = readBody(body);
  const text = { text: coveredText(view.tokens) };
  if ('problem' in view) return text;
  const { tree, table, graphql } = view;
  const rows = treeRows(tree, { toggled: new Map(treeIds(tree).map((id) => [id, true])), limits: new Map(), revealed: false });
  const shown = table && shownTable(table, tree, false);
  return {
    ...text,
    tree: rows.map(({ node }) => `${node.key ?? ''}: ${node.private ? '•••' : nodeText(node)}`).join('\n'),
    ...(shown ? { table: [shown.columns, ...shown.rows].map((row) => row.join(' | ')).join('\n') } : {}),
    ...(graphql ? { graphql: coveredText(graphql) } : {}),
  };
}

type BodyTree = { children?: BodyTree[] };
const treeIds = ({ children = [] }: BodyTree, id = '0'): string[] => [id, ...children.flatMap((child, i) => treeIds(child, `${id}/${i}`))];

function windowProblem(body: Body): Mismatch | undefined {
  const views = windowOf(body);
  const others = windowOf({ ...body, text: withOtherSecrets(body.text) });
  for (const [name, text] of Object.entries(views)) {
    const found = PRIVATE.exec(text);
    if (found) return { what: `the ${name} of a ${body.format} body shows a private value`, expected: '•••', got: `${text}\nthe body:\n${body.text}` };
    if (text !== others[name]) return { what: `another private value changes the ${name} of a ${body.format} body`, ...partOf(text, others[name] ?? '') };
  }
  const isRight = !('problem' in readBody(body));
  const lost = isRight ? missing(wordsLike('BODY', body.text), views.text ?? '') : [];
  return unseen(`the text of a ${body.format} body`, lost, `${views.text}\nthe body:\n${body.text}`);
}

/** The cases by hand, each with another private name each time. */
const HAND_NAMES = ['password', 'correo', 'user_token', 'secretKey', 'cvv'] as const;

function handBodies(): Body[] {
  const { text = '[]' } = savedCases('private').find(({ name }) => name === 'bodies.json') ?? {};
  return JSON.parse(text) as Body[];
}

/* ---------- oak-format ---------- */

const PACKAGE = resolve(ROOT, '..', 'oak-format', 'dist');

interface OakFormat {
  render(text: string, options?: { animated?: boolean; page?: string }): Promise<{ svg: string }>;
}

const htmlText = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const viewerHtml = (text: string): string => `<!doctype html><html lang="es"><meta charset="utf-8"><body><pre class="oak" data-animated>\n${htmlText(text)}</pre><script src="/dist/oak-format.js"></script></body></html>`;

async function openViewer(review: Review, person: Person): Promise<(text: string) => Promise<void>> {
  let shown = '';
  const base = await openServer(review, {
    routes: [],
    extra: async ({ pathname }, _, res) => {
      const file = pathname.startsWith('/dist/') ? inside(PACKAGE, pathname.slice(6)) : undefined;
      res.writeHead(200, { 'content-type': file === undefined ? (MIME['.html'] ?? '') : extname(file) === '.wasm' ? 'application/wasm' : (MIME[extname(file)] ?? 'application/octet-stream') });
      res.end(file === undefined ? shown : await readFile(file));
      return true;
    },
  });
  return async (text) => {
    shown = viewerHtml(text);
    await person.open(`${base}/`);
    await person.page.locator('svg[viewBox]').first().waitFor({ state: 'attached' });
  };
}

/** Opens each body in all its views; gives how many it opened. */
async function readBodies({ page }: Person): Promise<number> {
  const marks = page.locator('[data-oak-body]');
  await marks.first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => undefined);
  return page.evaluate(`(() => {
    const root = [...document.querySelectorAll('*')].find((el) => el.shadowRoot).shadowRoot;
    let opened = 0;
    for (const mark of root.querySelectorAll('[data-oak-body]')) {
      mark.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
      const dialog = root.querySelector('dialog[open]');
      if (!dialog) continue;
      opened++;
      window.__look();
      for (const tab of dialog.querySelectorAll('.oak-body-tabs button')) { tab.click(); window.__look(); }
      dialog.querySelector('.oak-body-close').click();
    }
    return opened;
  })()`);
}

/** A sequence with one message for each body. */
const messagesWith = (bodies: readonly Body[]): JsonObject => ({
  type: 'sequence',
  format: 3,
  bodies: Object.fromEntries(bodies.map((body, i) => [`b${i}`, { ...body }])),
  participants: [{ id: 'a' }, { id: 'b' }],
  steps: bodies.map((_, i) => ({ from: 'a', to: 'b', label: `m${i}`, body: `b${i}` })),
});

const codeText = (random: Random): string => random.pick(PAYLOADS);

/** The texts with code in every format, where a viewer shows them. */
const codeBodies = (): Body[] => [
  ...BODY_FORMATS.map((format): Body => ({ format, title: PAYLOADS[0], text: PAYLOADS.join('\n') })),
  { format: 'json', text: JSON.stringify(Object.fromEntries(PAYLOADS.map((code, i) => [i % 2 === 0 ? code : `n${i}`, code]))) },
  { format: 'csv', text: `id,"${PAYLOADS[0].replaceAll('"', '""')}"\n1,"${PAYLOADS[1]}"` },
];

/* ---------- the check ---------- */

const FILES = ['svg', 'svg-animated', 'html'] as const satisfies readonly RenderFormat[];
const PICTURES = ['png', 'pdf'] as const satisfies readonly RenderFormat[];

function readFileText(text: string): unknown {
  const { data, errors } = parseOak(text);
  if (errors.length > 0) throw new Error(errors.map(({ line, message }) => `${line}: ${message}`).join('\n'));
  return data;
}

async function run(review: Review): Promise<void> {
  const files = join(review.dir, 'files');
  mkdirSync(files, { recursive: true });
  review.onClose(() => rmSync(files, { recursive: true, force: true }));
  review.onClose(closeBrowser);
  const browser = await openBrowser(review);
  const person = await Person.of(browser);

  await person.page.goto('about:blank');
  await person.page.setContent(PAYLOADS.join(''));
  if ((await person.seen()).runs === 0) throw new Error('The page does not count the code that runs.');
  const coded = `x="${gzipSync(`{"\\u0053${SECRET.slice(1)}": 1}`).toString('base64')}"`;
  if (hiddenIn(Buffer.from(coded)) === undefined) throw new Error('A coded value is not found.');

  const bothOf = async (doc: unknown, other: unknown, formats: readonly RenderFormat[]): Promise<[Made[], Made[]]> => [await exported(files, doc, formats), await exported(files, other, formats)];
  const problemOf = async (doc: unknown, other: unknown, formats: readonly RenderFormat[]): Promise<Mismatch | undefined> => {
    const source = JSON.stringify(doc);
    const [own, others] = await bothOf(doc, other, formats);
    const found = filesProblem(own, others, source);
    const page = own.find(({ kind }) => kind === 'html');
    return found ?? (page && (await person.play(page.path, source)));
  };
  const saved = savedCases('private').filter(({ name }) => name.endsWith('.oak'));

  await review.each({ name: 'by-hand', ...casesFrom(saved.map(({ text }) => text)), canShrink: false, test: (text) => problemOf(readFileText(text), readFileText(withOtherHidden(text)), FILES) });

  await review.each({ name: 'body-by-hand', ...casesFrom(handBodies().flatMap((body) => HAND_NAMES.map((name): Body => ({ ...body, text: body.text.replaceAll('password', name) })))), canShrink: false, test: windowProblem });
  await review.each<TreeCase>({
    name: 'body',
    usual: 600,
    long: 10_000,
    make: (random) => ({ format: random.pick(TREE_FORMATS), tree: treeOf(random, 3) }),
    accepts: ({ format, tree }) => TREE_FORMATS.includes(format) && isObject(tree) && isRightTree(tree),
    test: (input) => windowProblem(bodyOfTree(input)),
  });

  const planProblem = async (plan: Plan, formats: readonly RenderFormat[]): Promise<Mismatch | undefined> => {
    const doc = documentOfPlan(plan);
    return withFile(await problemOf(doc, JSON.parse(withOtherHidden(JSON.stringify(documentOfPlan(plan, true)))), formats), doc);
  };
  await review.each<JsonObject>({
    name: 'code',
    usual: DOCUMENT_TYPES.length,
    long: 120,
    make: (random, index) => documentOf(random, { type: DOCUMENT_TYPES[index % DOCUMENT_TYPES.length] ?? 'flow', format: 3, text: codeText, hostileNames: false }),
    canShrink: false,
    test: async (doc) => {
      for (const { kind, path } of await exported(files, doc, FILES)) {
        await person.open(pathToFileURL(path).href);
        const found = await person.codeProblem(kind);
        if (found) return found;
      }
      return undefined;
    },
  });
  if (existsSync(join(PACKAGE, 'index.js'))) await reviewPackage(review, person, saved.map(({ text }) => text));
  else review.note('oak-format is not next to this folder: it was not looked at');

  await review.each<Plan>({ name: 'places', usual: PLACES.length * 2, long: 180, make: planOf, accepts: isPlan, test: (plan) => planProblem(plan, FILES) });
  await review.each<Plan>({ name: 'pictures', usual: 1, long: 6, make: (random) => ({ places: PLACES, seed: random.below(1_000_000), isPages: false }), accepts: isPlan, test: (plan) => planProblem(plan, PICTURES) });
}

const pageIds = (doc: unknown): (string | undefined)[] => (isObject(doc) && Array.isArray(doc.pages) ? doc.pages.map((page) => (isObject(page) ? String(page.id) : undefined)) : [undefined]);

async function reviewPackage(review: Review, person: Person, texts: string[]): Promise<void> {
  const { render } = (await import(pathToFileURL(join(PACKAGE, 'index.js')).href)) as OakFormat;
  await review.each({
    name: 'oak-format',
    ...casesFrom(texts),
    canShrink: false,
    test: async (text) => {
      const pages = pageIds(readFileText(text));
      for (const animated of [false, true]) {
        const drawn = (source: string): Promise<Made[]> =>
          Promise.all(pages.map(async (page) => ({ kind: animated ? 'svg-animated' : 'svg', path: '', bytes: Buffer.from((await render(source, { animated, ...(page === undefined ? {} : { page }) })).svg) })));
        const found = filesProblem(await drawn(text), await drawn(withOtherHidden(text)), text);
        if (found) return { ...found, what: `oak-format: ${found.what}` };
      }
      return undefined;
    },
  });
  const show = await openViewer(review, person);
  const opened = async (doc: JsonObject, count: number): Promise<Mismatch | undefined> => {
    await show(toOak(doc));
    const marks = await readBodies(person);
    return marks === count ? undefined : { what: 'oak-format: a body does not open', expected: `${count} bodies`, got: `${marks} bodies` };
  };
  await review.each<JsonObject>({
    name: 'oak-format-bodies',
    ...casesFrom([messagesWith(handBodies())]),
    canShrink: false,
    test: async (doc) => {
      const found = await opened(doc, handBodies().length);
      const { secret, words } = await person.seen();
      if (secret) return { what: 'oak-format: the window of a body shows a private value', expected: '•••', got: secret };
      return found ?? (words.some((word) => word.startsWith('BODY')) ? undefined : { what: 'oak-format: the window of a body does not show what is not private', expected: 'BODY', got: words.join() });
    },
  });
  await review.each<JsonObject>({
    name: 'oak-format-code',
    ...casesFrom([messagesWith(codeBodies())]),
    canShrink: false,
    test: async (doc) => (await opened(doc, codeBodies().length)) ?? person.codeProblem('viewer of oak-format'),
  });
}

export const check: ReviewCheck = { name: 'private', about: 'No private value gets into what is exported, what the author shows is seen, and no text runs as code.', run };
