import { readFileSync, writeFileSync } from 'node:fs';
import { imagesOf, lastOf, textOf, type Answer, type FakeModel, type Heard, type Script } from './model.js';
import { must, type Talk } from './talk.js';

/* What can happen between a person, the assistant and its model. The texts that are looked for are those of the files. */

export interface Story {
  name: string;
  file: string;
  /** What the model answers. */
  script: Script;
  /** The file is open and the model connected. */
  live(talk: Talk, model: FakeModel, disk: Disk): Promise<void>;
}

/** The file from outside: another person, or another program. */
export interface Disk {
  read(): string;
  write(text: string): void;
}

const SHOP = `architecture right

# Lo que ve el cliente
web "Tienda"
api "Pedidos"
db "Base"

web -> api : Compra
api -> db : Guarda
`;

const BIG = `architecture right

${Array.from({ length: 500 }, (_, i) => `svc${i} "Servicio ${i}" [lines: ["Equipo ${i % 9}", "Plataforma de pedidos y cobros"]]`).join('\n')}
`;

const TALKS = `sequence

participant cliente "Cliente"
participant caja "Caja"

cliente ->> caja : Paga el pedido
`;

const WAREHOUSE = `page bodega "Bodega"
  flow right
${Array.from({ length: 12 }, (_, i) => `  estante${i} "Estante ${i}"`).join('\n')}
`;
const PAGES = `pages

page tienda "Tienda"
  flow right
  web "Tienda"
  api "Pedidos"
  web -> api

${WAREHOUSE}`;

const call = (name: string, input: object): Answer => ({ calls: [{ name, input }] });
const edit = (old_text: string, new_text: string): Answer => call('edit_text', { edits: [{ old_text, new_text }] });
const RENAMED = edit('web "Tienda"', 'web "Portal"');
const DONE: Answer = { text: 'Listo: la tienda ahora se llama Portal.' };
const first = ({ heard }: FakeModel): Heard => heard[0] ?? { messages: [], tools: [], key: undefined, hungUp: false };

/** The answer of a tool that this request brings back. */
const answered = (heard: Heard, words: RegExp, then: Answer): Answer => (words.test(textOf(lastOf(heard))) ? then : { text: `No llegó ${words}: ${textOf(lastOf(heard))}` });

/** One black point. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PICTURE = { name: 'pizarra.png', mimeType: 'image/png', buffer: PNG };

const takesPortal = (talk: Talk): Promise<void> => talk.person.reads('the new name', (text) => text.includes('web "Portal"'));

export const STORIES: readonly Story[] = [
  {
    name: '01-by-steps',
    file: SHOP,
    script: [
      call('read', { what: 'elements', ids: ['web'] }),
      call('command_help', { names: ['add_node', 'connect'] }),
      call('run_commands', { calls: [{ name: 'set_text', args: { id: 'web', text: 'Portal' } }] }),
      call('look', {}),
      ({ messages }) => (messages.some((message) => imagesOf(message).length > 0) ? DONE : { text: 'No llegó el dibujo.' }),
    ],
    async live(talk) {
      await talk.ask('Cambia la tienda a Portal');
      await talk.ends('ready');
      await talk.says('Listo: la tienda ahora se llama Portal.');
      must(!talk.person.text().includes('Portal'), 'the file waits until the person applies', talk.person.text());
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '02-refused-and-put-right',
    file: SHOP,
    script: [
      call('run_commands', { calls: [{ name: 'delete', args: { ids: ['tienda'] } }] }),
      (heard) => answered(heard, /tienda/, RENAMED),
      DONE,
    ],
    async live(talk) {
      await talk.ask('Cambia la tienda a Portal');
      await talk.ends('ready');
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '03-wrong-and-repaired',
    file: SHOP,
    script: [
      edit('web -> api : Compra', 'web -> apis : Compra'),
      { text: 'Listo.' },
      (heard) => answered(heard, /apis/, edit('web -> apis : Compra', 'web -> api : Paga')),
      { text: 'La conexión ahora dice Paga.' },
    ],
    async live(talk) {
      await talk.ask('La conexión dice Paga');
      await talk.ends('ready');
      await talk.apply();
      await talk.person.reads('the new words', (text) => text.includes('web -> api : Paga'));
    },
  },
  {
    name: '04-the-line-is-cut',
    file: SHOP,
    script: [RENAMED, { text: 'Ahora voy a', cut: 'line' }],
    async live(talk) {
      await talk.ask('Cambia la tienda a Portal');
      await talk.ends('ready');
      await talk.says(talk.person.words.collab.assist.failed);
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '05-stopped-halfway',
    file: SHOP,
    script: [RENAMED, { text: 'Pienso en los colores', hangs: true }],
    async live(talk, model) {
      await talk.ask('Cambia la tienda a Portal y mejora los colores');
      await talk.says(/Pienso en los/);
      await talk.stop();
      await talk.ends('ready');
      await talk.says(talk.person.words.collab.assist.stopped);
      await talk.person.page.waitForTimeout(300);
      must(model.heard[1]?.hungUp === true, 'the model is told to stop', 'the request goes on, and the person pays for it');
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '06-big-file',
    file: BIG,
    script: [call('read', { what: 'elements', ids: ['svc217'] }), (heard) => answered(heard, /Servicio 217/, edit('svc217 "Servicio 217"', 'svc217 "Cobros"')), { text: 'El servicio 217 ahora es Cobros.' }],
    async live(talk, model) {
      await talk.ask('El servicio 217 se llama Cobros');
      await talk.ends('ready');
      const letters = first(model).messages.reduce((sum, message) => sum + textOf(message).length, 0);
      must(letters < 60_000, 'a big file does not go whole to the model', `${letters} letters`);
      await talk.apply();
      await talk.person.reads('the new name, and all the others', (text) => text.includes('svc217 "Cobros"') && text.split('\n').length === BIG.split('\n').length);
    },
  },
  {
    name: '07-picture',
    file: SHOP,
    script: [(heard) => (imagesOf(lastOf(heard)).length === 1 ? RENAMED : { text: 'No llegó la imagen.' }), DONE],
    async live(talk) {
      await talk.addPicture(PICTURE);
      await talk.ask('Ponle el nombre de la pizarra');
      await talk.ends('ready');
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '08-model-without-images',
    file: SHOP,
    script: [{ refuses: { status: 400, message: 'This model does not support image input.' } }, ({ messages }) => (messages.some((message) => imagesOf(message).length > 0) ? { text: 'Volvió la imagen.' } : RENAMED), DONE],
    async live(talk) {
      await talk.addPicture(PICTURE);
      await talk.ask('Ponle el nombre de la pizarra');
      await talk.ends('ready');
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '09-model-without-tools',
    file: SHOP,
    script: [
      { refuses: { status: 400, message: 'fake-model does not support tools' } },
      ({ tools }) => ({ text: tools.length > 0 ? 'Volvieron las herramientas.' : `\`\`\`oak\n${SHOP.replace('"Tienda"', '"Portal"')}\`\`\`\nLa tienda ahora se llama Portal.` }),
    ],
    async live(talk) {
      await talk.ask('Cambia la tienda a Portal');
      await talk.ends('ready');
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '10-two-at-once',
    file: SHOP,
    script: [RENAMED, DONE],
    async live(talk, _, disk) {
      await talk.ask('Cambia la tienda a Portal');
      await talk.ends('ready');
      disk.write(disk.read().replace('db "Base"', 'db "Base de pedidos"'));
      await talk.says(talk.person.words.collab.preview.stale);
      await talk.apply();
      await takesPortal(talk);
      must(talk.person.text().includes('db "Base de pedidos"'), 'what another person did stays', talk.person.text());
    },
  },
  {
    name: '11-chosen-connection',
    file: SHOP,
    script: [(heard) => (/web->api/.test(textOf(lastOf(heard))) ? edit('web -> api : Compra', 'web -> api : Compra [line: dashed]') : { text: 'No llegó lo elegido.' }), { text: 'La conexión ahora es punteada.' }],
    async live(talk) {
      await talk.person.closeSheet();
      await talk.person.pressDrawn('Compra');
      await talk.ask('Hazla punteada');
      await talk.ends('ready');
      await talk.apply();
      await talk.person.reads('the dashed line', (text) => /web -> api : Compra \[line: dashed\]/.test(text));
    },
  },
  {
    name: '12-remembers',
    file: SHOP,
    script: [
      { text: 'La pieza más delicada es la base.' },
      ({ messages }) => {
        const before = messages.map(textOf).join('\n');
        return before.includes('¿Cuál es la más delicada?') && before.includes('La pieza más delicada es la base.') ? edit('db "Base"', 'db "Base" [fill: "#fde8e8"]') : { text: 'No recuerda.' };
      },
      { text: 'La base ahora es roja.' },
    ],
    async live(talk) {
      await talk.ask('¿Cuál es la más delicada?');
      await talk.ends('ready');
      await talk.person.page.reload();
      await talk.person.canvas().waitFor();
      await talk.open();
      await talk.ends('past');
      await talk.ask('Entonces píntala de rojo');
      await talk.ends('ready');
      await talk.apply();
      await talk.person.reads('the colour', (text) => /db "Base" \[fill: "#fde8e8"\]/.test(text));
    },
  },
  {
    name: '13-bad-key-and-again',
    file: SHOP,
    script: [{ refuses: { status: 401, message: 'Incorrect API key provided: sk-review-0123456789' } }, RENAMED, DONE],
    async live(talk) {
      await talk.ask('Cambia la tienda a Portal');
      await talk.ends('error');
      must(!(await talk.panel().innerText()).includes('sk-review'), 'an error never shows the key', await talk.panel().innerText());
      await talk.person.button(talk.person.words.collab.common.retry, talk.last(), { leaves: true });
      await talk.ends('ready');
      await talk.apply();
      await takesPortal(talk);
    },
  },
  {
    name: '14-a-page-that-goes',
    file: PAGES,
    script: [edit(WAREHOUSE, ''), { text: 'Quité la bodega.' }],
    async live(talk) {
      const { preview } = talk.person.words.collab;
      await talk.ask('Deja solo la tienda');
      await talk.ends('ready');
      await talk.says(preview.wipes(12, 14));
      await talk.says('Bodega');
      await talk.applySure();
      await talk.person.reads('only the first page', (text) => text.includes('page tienda') && !text.includes('bodega'));
    },
  },
  {
    name: '15-another-type',
    file: SHOP,
    script: [edit(SHOP, TALKS), { text: 'Ahora es una secuencia.' }, (heard) => answered(heard, /type sequence/, { text: 'Sí, lo pediste: ahora es una secuencia.' })],
    async live(talk) {
      const { person } = talk;
      const { collab, shell } = person.words;
      await talk.ask('Muéstralo como una secuencia');
      await talk.ends('ready');
      await talk.says(collab.preview.replaced(shell.kinds.architecture, shell.kinds.sequence));
      await talk.see();
      await person.finds(talk.bar().getByText(collab.proposalView.otherType, { exact: true }), collab.proposalView.otherType);
      await person.sees('Paga el pedido');
      await person.role('radio', collab.proposalView.before);
      await person.sees('Compra');
      await person.role('radio', collab.proposalView.after);
      await person.sees('Paga el pedido');
      must(person.text() === SHOP, 'the file waits until the person applies', person.text());
      await talk.applyFromBar();
      await person.reads('the other type', (text) => text.startsWith('sequence') && !text.includes('Compra'));
      await person.sees('Paga el pedido');
      await talk.open();
      await talk.ends('applied');
    },
  },
];

export const diskOf = (path: string): Disk => ({ read: () => readFileSync(path, 'utf8'), write: (text) => writeFileSync(path, text) });
