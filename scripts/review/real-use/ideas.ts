import type { Locator } from 'playwright';
import { Trouble, type Person } from './person.js';

/* The 20 ideas of format 3, each one made from an empty file with the interface only. */

export interface Idea {
  name: string;
  /** What the folder has before. */
  files?: Readonly<Record<string, string>>;
  /** Makes it, and checks the file and the drawing. */
  make(person: Person): Promise<void>;
  /** Plays it and checks what moves; without it there is nothing to play. */
  play?(person: Person): Promise<void>;
}

/** Not words of the editor: a drawing in English says some usual names in English. */
const SHOP = ['Kiosko', 'Motor', 'Bodega'] as const;
const ORDERS = 'id,producto,total,estado\n1,Zapatillas,45990,pagado\n2,Polera,12990,pendiente\n3,Gorro,7990,pagado';
const LOADS = 'id,caja,hora,ms\n1,Kiosko,1,10\n2,Motor,1,80\n3,Bodega,1,300\n4,Kiosko,2,20\n5,Motor,2,200\n6,Bodega,2,650';
const BODY = '{\n  "total": 45990,\n  "token": "tok_9f2"\n}';

async function shop(person: Person): Promise<void> {
  await person.newDiagram(person.words.shell.starters.architecture);
  await person.boxes(...SHOP);
}

type DataKind = keyof Person['words']['data']['kinds'];

/** The step that asks for the type of a new datum: it is made at once, and open. */
function pressKind(person: Person, kind: DataKind): Promise<void> {
  const { one } = person.words.data.kinds[kind];
  return person.press(person.page.getByRole('button', { name: new RegExp(`^${one} `) }), one);
}

async function newDatum(person: Person, kind: DataKind, name: string): Promise<void> {
  const { data, dataEditor, shell } = person.words;
  await person.side(shell.panels.data);
  await person.button(data.addDatum);
  await pressKind(person, kind);
  await person.write(dataEditor.name, name);
}

/** Opens a datum in its row, or closes it. */
async function pressDatum(person: Person, name: string, isOpen: boolean): Promise<void> {
  const rows = person.page.getByRole('list', { name: person.words.data.list, exact: true });
  await person.press(rows.getByRole('button', { name: new RegExp(`^${name} `), expanded: isOpen }), name);
}

/** A table of data, pasted. It is closed at the end: a press on a box would put it there. */
async function table(person: Person, name: string, rows: string): Promise<void> {
  const { data, dataEditor } = person.words;
  await newDatum(person, 'table', name);
  await person.button(data.add);
  await person.write(data.paste, rows);
  await person.button(data.preview);
  await person.button(dataEditor.useRows);
  await person.reads('the table', (text) => text.includes(`dataset ${name}`) && text.includes(rows.split('\n').at(-1)?.replaceAll(',', ', ') ?? ''));
  await pressDatum(person, name, true);
  await person.closeSheet();
}

/** A body in the panel, with the text that somebody writes. */
async function body(person: Person, name: string, text: string): Promise<void> {
  const { bodies } = person.words;
  await newDatum(person, 'body', name);
  await person.button(bodies.edit);
  await person.write(bodies.editor, text);
  await person.button(bodies.save);
  await person.reads('the body', (saved) => saved.includes(`body ${name} json`) && saved.includes('"token": "tok_9f2"'));
}

/** The tree of a body hides what is private until somebody asks for it. */
async function hides(person: Person, secret: string): Promise<void> {
  const { bodies } = person.words;
  const row = (text: string): Locator => person.page.getByRole('treeitem').filter({ hasText: text });
  await person.role('tab', bodies.tabs.tree);
  await person.finds(row('•••'), bodies.hidden);
  if ((await row(secret).count()) > 0) throw new Trouble({ what: 'a private value is on the screen before somebody asks for it', expected: '•••', got: secret });
  await person.button(bodies.reveal);
  await person.finds(row(secret), secret);
}

/** A box of the drawing with its properties open, and one of their groups. */
async function sectionOf(person: Person, box: string, title: string): Promise<Locator> {
  await person.pressDrawn(box);
  await person.side();
  return person.section(title);
}

async function newStep(person: Person): Promise<void> {
  await person.letGo();
  await person.steps();
  await person.button(person.words.animation.actions.newStep);
}

type ActionKind = keyof Person['words']['animation']['actions']['kinds'];

/** An action of the last step, and the pieces that it asks for in the drawing. */
async function addAction(person: Person, kind: ActionKind, ...pieces: string[]): Promise<void> {
  const { actions } = person.words.animation;
  await person.button(actions.addHere(actions.kinds[kind]));
  for (const piece of pieces) await person.pressDrawn(piece);
  if (kind === 'send') await person.button(actions.pick.done);
}

async function readyPiece(person: Person, group: 'motion' | 'scene' | 'chain' | 'case', card: { name: string; about: string }): Promise<void> {
  const { readyPanel, shell } = person.words;
  await person.closeSheet();
  await person.side(shell.panels.motions);
  await person.role('radio', readyPanel.group[group]);
  await person.button(readyPanel.card(card.name, card.about));
  await person.press(person.page.getByRole('button', { name: new RegExp(`^${readyPanel.add}(?! )|^${readyPanel.addLinks(1)}$|^${readyPanel.addLinks(2)}$`) }).last(), readyPanel.add);
}

const watchScene = async (person: Person, ...comes: (string | RegExp)[]): Promise<void> => {
  await person.watch('scene', ...comes);
  await person.pauses();
  await person.leave();
};

export const IDEAS: readonly Idea[] = [
  {
    name: '01-ready-animation',
    async make(person) {
      await shop(person);
      await readyPiece(person, 'motion', person.words.ready.motions.explosion);
      await person.reads('the animation on a box', (text) => /motion explosion/.test(text) && /play explosion on/.test(text));
    },
    play: (person) => watchScene(person, 'Motor'),
  },
  {
    name: '02-ready-scene',
    async make(person) {
      await shop(person);
      await readyPiece(person, 'scene', person.words.ready.scenes.aprobado);
      await person.reads('the steps of the scene', (text) => (text.match(/^ {2}step/gm)?.length ?? 0) >= 2 && /send /.test(text));
    },
    play: (person) => watchScene(person, 'Motor'),
  },
  {
    name: '03-chain',
    async make(person) {
      await shop(person);
      const { ready, readyPanel } = person.words;
      await readyPiece(person, 'chain', { name: ready.chain.effects.rebote, about: readyPanel.effects.rebote });
      await person.reads('one animation for each box', (text) => (text.match(/play rebote on/g)?.length ?? 0) === SHOP.length);
    },
    play: (person) => watchScene(person, 'Bodega'),
  },
  {
    name: '04-numbers-and-texts',
    async make(person) {
      const { fields } = person.words.play;
      await shop(person);
      await newStep(person);
      await addAction(person, 'count', 'Bodega');
      await person.write(fields.to, '1200');
      await person.write(fields.after, ' CLP');
      await addAction(person, 'write', 'Motor');
      await person.write(fields.text, 'Pagado');
      await person.reads('the count and the text', (text) => /count \S+ 0 -> 1200 \[.*after: " CLP"/.test(text) && /write \S+ "?Pagado/.test(text));
    },
    play: (person) => watchScene(person, /1[.,]200 CLP/, 'Pagado'),
  },
  {
    name: '05-camera',
    async make(person) {
      const { fields } = person.words.play;
      const { actions } = person.words.animation;
      await shop(person);
      await newStep(person);
      await addAction(person, 'camera');
      await person.choose(fields.shows, fields.views.to);
      await person.choose(actions.on, /^Motor/);
      await person.reads('the camera', (text) => /camera motor/.test(text));
    },
    async play(person) {
      await person.watch('scene', 'Motor');
      await person.comesNearer('Motor');
      await person.leave();
    },
  },
  {
    name: '06-tap',
    async make(person) {
      const { tap } = person.words.inspector;
      await shop(person);
      const group = await sectionOf(person, 'Motor', tap.title);
      await person.choose(tap.what, tap.falls, group);
      await person.role('radio', tap.hints.hand);
      await person.reads('the tap', (text) => /^on tap motor \[hint: hand\]/m.test(text));
    },
    async play(person) {
      const { stage } = person.words.play;
      await person.watch('touch', 'Motor');
      await person.pressOnStage('Motor');
      await person.pauses();
      await person.button(stage.reset, person.page, { leaves: true });
      await person.leave();
    },
  },
  {
    name: '07-endpoints',
    async make(person) {
      const { boxData, service } = person.words.inspector;
      await shop(person);
      await person.button(boxData.add, await sectionOf(person, 'Motor', boxData.title));
      await pressKind(person, 'endpoint');
      await person.choose(service.method, 'POST');
      await person.write(service.path, '/pedidos');
      await person.write(service.status, '201');
      await person.reads('the endpoint', (text) => /endpoint \S+ POST \/pedidos \[status: 201\]/.test(text));
      await person.sees('POST', '/pedidos', '201');
    },
  },
  {
    name: '08-packet-data',
    async make(person) {
      const { packets } = person.words;
      const { data } = packets;
      await shop(person);
      await newDatum(person, 'packet', 'pedido');
      const group = await person.section(data.title);
      for (const [at, [name, value]] of [['total', '45990'], ['token', 'tok_9f2']].entries()) {
        await person.button(data.add, group);
        await person.write(data.nameOf(at + 1), name ?? '', group);
        await person.write(data.valueOf(name ?? ''), value ?? '', group);
      }
      await person.press(group.getByRole('checkbox', { name: data.private }).last(), data.private);
      await person.press(group.getByRole('radio', { name: data.opens.always, exact: true }), data.opens.always);
      await person.reads('the data of the packet', (text) => /total: 45990/.test(text) && /token: "?tok_9f2"? \[private\]/.test(text) && /open: always/.test(text));
      await person.closeSheet();
      await newStep(person);
      await addAction(person, 'send', 'Kiosko', 'Motor');
      await person.reads('the packet on its way', (text) => /send pedido kiosko -> motor/.test(text));
    },
    play: (person) => watchScene(person, '45990', '•••'),
  },
  {
    name: '09-technical-case',
    async make(person) {
      await shop(person);
      await readyPiece(person, 'case', person.words.ready.cases.reintentos);
      await person.reads('the steps of the case', (text) => (text.match(/^ {2}step/gm)?.length ?? 0) >= 3);
    },
    play: (person) => watchScene(person, 'Bodega'),
  },
  {
    name: '10-times',
    async make(person) {
      const { traces, tabs } = person.words.cases;
      await shop(person);
      await person.letGo();
      await person.steps();
      await person.role('tab', tabs.times);
      await person.button(traces.add);
      for (const [from, to] of [['Kiosko', 'Motor'], ['Motor', 'Bodega']]) await person.choose(traces.pickList, traces.link(from ?? '', to ?? ''));
      await person.button(traces.done);
      await person.takes(traces.link('Kiosko', 'Motor'), 20);
      await person.takes(traces.link('Motor', 'Bodega'), 35);
      await person.turnTo(traces.limit, [traces.lessLimit, traces.moreLimit], 50);
      await person.reads('the times', (text) => /kiosko -> motor \[latency: 20ms\]/.test(text) && /motor -> bodega \[latency: 35ms\]/.test(text) && /trace .*\[limit: 50ms\]\n {2}kiosko -> motor\n {4}motor -> bodega/.test(text));
      await person.sees('20 ms', '35 ms', '55 ms');
    },
  },
  {
    name: '11-data',
    async make(person) {
      const { data, shell } = person.words;
      await shop(person);
      await table(person, 'pedidos', ORDERS);
      await person.side(shell.panels.data);
      await pressDatum(person, 'pedidos', false);
      await person.button(data.addRow);
      await person.reads('four columns with their types and a new row', (text) => /columns id number, producto text, total number, estado text/.test(text) && (text.match(/^ {2}row /gm)?.length ?? 0) === 4);
    },
  },
  {
    name: '12-live-table',
    async make(person) {
      const { liveTable } = person.words.inspector;
      await shop(person);
      await table(person, 'pedidos', ORDERS);
      const group = await sectionOf(person, 'Bodega', liveTable.title);
      await person.choose(liveTable.dataset, 'pedidos', group);
      await person.reads('the table in the box', (text) => /bodega "Bodega" \[table: pedidos/.test(text));
      await person.sees('Zapatillas', 'Polera', 'Gorro');
      await person.closeSheet();
      await newStep(person);
      await addAction(person, 'insert');
      await person.reads('the new row', (text) => /insert pedidos 4/.test(text));
    },
    play: (person) => watchScene(person, 'Zapatillas', /^4$/),
  },
  {
    name: '13-cases',
    async make(person) {
      const { cases, tabs } = person.words.cases;
      const { actions } = person.words.animation;
      await shop(person);
      await person.letGo();
      await person.steps();
      await person.role('tab', tabs.cases);
      await person.button(cases.blank);
      await person.write(cases.name, 'Compra normal');
      await person.expects('201');
      await person.button(actions.newStep);
      await addAction(person, 'send', 'Kiosko', 'Motor');
      await addAction(person, 'send', 'Motor', 'Kiosko');
      await person.reads('the case', (text) => /scenario \S+ "Compra normal" \[expect: 201\]/.test(text) && /send \S+ kiosko -> motor/.test(text) && /send \S+ motor -> kiosko/.test(text));
    },
    async play(person) {
      const { stage } = person.words.play;
      await person.watch('touch', 'Motor');
      if (person.isTouch) await person.choose(stage.pickCase, 'Compra normal');
      else await person.button('Compra normal');
      await person.pauses();
      await person.page.getByRole('status').filter({ hasText: stage.notExpected }).waitFor({ timeout: 8000 });
      await person.leave();
    },
  },
  {
    name: '14-messages-with-bodies',
    async make(person) {
      const { inspector, bodies, shell } = person.words;
      const { participants, messageTag } = inspector.sequence;
      await person.newDiagram(shell.starters.sequence);
      await body(person, 'pedido', BODY);
      await person.closeSheet();
      await person.palette(participants.actor, participants.service, messageTag);
      await person.reads('a message', (text) => /-> /.test(text));
      await person.side();
      const group = await person.section(bodies.carried);
      await person.choose(bodies.which, 'pedido', group);
      await person.reads('the body of the message', (text) => /-> \S+ : .*\[body: pedido\]/.test(text));
      await hides(person, 'tok_9f2');
    },
  },
  {
    name: '15-body',
    async make(person) {
      await person.newDiagram(person.words.shell.starters.flow);
      await body(person, 'pedido', BODY);
      await hides(person, 'tok_9f2');
    },
  },
  {
    name: '16-chart',
    async make(person) {
      const { chartPanel, starters } = person.words.shell;
      await person.newDiagram(starters.chart);
      await table(person, 'pedidos', ORDERS);
      await person.side();
      await person.role('radio', chartPanel.fromTable);
      await person.choose(chartPanel.by, 'producto');
      await person.choose(chartPanel.measure, chartPanel.sum('total'));
      await person.reads('the data of the chart', (text) => /data pedidos \[by: producto, sum: total\]/.test(text));
      await person.sees('Zapatillas', 'Polera');
    },
  },
  {
    name: '17-sankey',
    async make(person) {
      const { sankey, shell } = person.words;
      const { panel } = sankey;
      await person.newDiagram(shell.starters.sankey);
      await person.side();
      for (const [at, name] of ['Web', 'Pagado'].entries()) {
        await person.button(panel.addNode);
        await person.write(panel.name(at + 1), name);
      }
      await person.button(panel.addLink);
      await person.reads('the nodes', (text) => /"?Web/.test(text) && /Pagado/.test(text));
      await person.write(panel.value(1), '120');
      await person.reads('the link', (text) => /-> \S+ : 120/.test(text));
      await person.sees('Web', 'Pagado', '120');
    },
  },
  {
    name: '18-heat',
    async make(person) {
      const { heat, tabs } = person.words.cases;
      await shop(person);
      await table(person, 'carga', LOADS);
      await person.steps();
      await person.role('tab', tabs.heat);
      await person.choose(heat.data, 'carga');
      await person.choose(heat.metric, 'ms');
      await person.choose(heat.on, 'caja');
      await person.choose(heat.time, 'hora');
      await person.reads('the heat', (text) => /heat ms \[data: carga, on: caja, time: hora/.test(text));
      await person.sees('650', '200', '20');
    },
    async play(person) {
      const { stage } = person.words.play;
      await person.watch('touch', '650');
      const slider = person.page.getByRole('slider', { name: stage.moment('hora') });
      await slider.fill('0');
      await (await person.onStage('300')).waitFor();
      await person.leave();
    },
  },
  {
    name: '19-events',
    async make(person) {
      const { panel } = person.words.topic;
      await person.newDiagram(person.words.shell.starters.topic);
      await person.side();
      for (const [at, key] of ['Ana', 'Beto', 'Ana'].entries()) {
        await person.button(panel.addEvent);
        await person.write(panel.key(at + 1), key);
        await person.write(panel.label(at + 1), at === 2 ? 'pagado' : 'creado');
      }
      await person.button(panel.addGroup);
      await person.write(panel.groupName(1), 'Correo');
      await person.reads('the events and who reads', (text) => (text.match(/^event (Ana|Beto) "?(creado|pagado)/gm)?.length ?? 0) === 3 && /^group \S+ "?Correo/m.test(text));
      await person.sees('Ana', 'Beto', 'Correo');
    },
    play: (person) => watchScene(person, 'Correo'),
  },
  {
    name: '20-meters',
    async make(person) {
      const { meter } = person.words.inspector;
      await shop(person);
      const group = await sectionOf(person, 'Motor', meter.title);
      await person.button(meter.add, group);
      await person.write(meter.value, '90', group);
      await person.write(meter.crit, '85', group);
      await person.reads('the meter', (text) => /meter: cpu/.test(text) && /value: 90/.test(text) && /crit: 85/.test(text));
      await person.sees('cpu', '90');
    },
  },
];

/** Not an idea: a file of Mermaid, that the editor only shows. */
export const READ_ONLY: Idea = {
  name: 'read-only',
  files: { 'review.mmd': 'flowchart LR\n  kiosko[Kiosko] --> motor[Motor]\n  motor --> bodega[Bodega]\n' },
  async make(person) {
    const { data, shell } = person.words;
    await person.openFile();
    await person.sees(...SHOP);
    await person.look();
    await person.side(shell.panels.data);
    await person.finds(person.page.getByRole('tabpanel').or(person.page.getByRole('dialog')).getByText(data.imported), data.imported);
  },
  async play(person) {
    await person.watch('build', 'Motor');
    await person.pauses();
    await person.leave();
  },
};
