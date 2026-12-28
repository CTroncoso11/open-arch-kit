import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { isObject } from '../../src/model/index.js';

/* What people ask the assistant for, and how to know, without a person, that it was done. */

export interface After {
  text: string;
  /** The parsed file. */
  doc: JsonObject;
  /** The parsed file of before. */
  before: JsonObject;
  answer: string;
  changed: boolean;
}

export interface EvalRequest {
  name: string;
  text: string;
  prompt: string;
  selection?: readonly string[];
  past?: readonly { prompt: string; answer: string }[];
  /** What is missing, in a few words; undefined when it is right. */
  wrong(after: After): string | undefined;
}

const SHOP = `architecture right format 2
title "Compra"

color marca "#c33c00"

style .critico [stroke: marca, weight: 2.5]

zone nube "Nube"
  api "API de pedidos" [tech: nestjs]
  db "Pedidos" [tech: postgres, class: critico]
  cola "Cola" [kind: queue]
web "Tienda web" [tech: react]
pago "Pasarela" [kind: external-system]

web -> api : Compra
api -> db : Guarda
api -> cola : Avisa
api -> pago : Cobra
`;

const FLOW = `flow down
title "Reembolso"

inicio "Llega el pedido" [kind: start]
revisa "Revisar compra"
decide "¿Está en plazo?" [kind: decision]
paga "Devolver dinero"
fin "Fin" [kind: end]

inicio -> revisa
revisa -> decide
decide -> paga : sí
paga -> fin
`;

const SEQUENCE = `sequence
actor cli "Cliente"
service api "API"
database db "Base"

cli -> api : POST /login
api -> db : Busca usuario
db --> api : Usuario
api --> cli : 200
`;

const TABLES = `er right
entity users "Usuarios"
  id uuid [pk]
  email text
entity orders "Pedidos"
  id uuid [pk]
  user_id uuid [fk]

users ||..o{ orders [fromColumns: [id], toColumns: [user_id]]
`;

const CHART = `chart bar
title "Ventas 2026"
unit "M CLP"
categories Ene, Feb, Mar
series Ventas 12, 19, 9
`;

const GANTT = `gantt
workdays
section "Diseño"
  relev "Relevamiento" [start: 2026-11-02, duration: 2w]
  maqueta "Maqueta" [after: relev, duration: 1w]
section "Construcción"
  api "API" [after: maqueta, duration: 3w]
`;

/** So many boxes that writing it all again takes more than what the assistant of before could write. */
const BIG_COUNT = 420;
const BIG = `architecture right
title "Mapa de servicios"

${Array.from({ length: BIG_COUNT }, (_, i) => `svc${i} "Servicio ${i}" [lines: ["Equipo ${i % 12}", "Plataforma de pedidos y cobros"]]`).join('\n')}

${Array.from({ length: BIG_COUNT - 1 }, (_, i) => `svc${i} -> svc${i + 1} : Llama a ${i + 1}`).join('\n')}
`;

/* ---------- to look in a file ---------- */

const list = (value: Json | undefined): JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** Every object of the file, with the ones inside others. */
function everything(value: Json | undefined): JsonObject[] {
  if (Array.isArray(value)) return value.flatMap(everything);
  return isObject(value) ? [value, ...Object.values(value).flatMap(everything)] : [];
}

const find = (doc: JsonObject, id: string): JsonObject | undefined => everything(doc).find((item) => item.id === id);
const nameOf = (item: JsonObject): string => String(item.title ?? item.label ?? item.text ?? item.name ?? '');
const named = (doc: JsonObject, name: RegExp): JsonObject | undefined => everything(doc).find((item) => typeof item.id === 'string' && name.test(nameOf(item)));
const edges = (doc: JsonObject): JsonObject[] => list(doc.edges);
const edge = (doc: JsonObject, from: Json | undefined, to: Json | undefined): JsonObject | undefined => edges(doc).find((item) => item.from === from && item.to === to);
const written = (value: Json | undefined): string => JSON.stringify(value ?? null).toLowerCase();

/** The first thing that is not there. */
const all = (...facts: readonly (readonly [is: unknown, what: string])[]): string | undefined => facts.find(([is]) => !is)?.[1];

/** Everything of before is still there, but for what the request takes away. */
const keeps = (after: After, ...gone: string[]): boolean =>
  everything(after.before)
    .filter((item) => typeof item.id === 'string' && !gone.includes(item.id))
    .every((item) => find(after.doc, String(item.id)) !== undefined);

const actionsOf = (doc: JsonObject, kind: string): JsonObject[] => everything(doc).filter((item) => item.do === kind);

export const REQUESTS: readonly EvalRequest[] = [
  {
    name: 'add-and-connect',
    text: SHOP,
    prompt: 'Agrega un Redis de caché dentro de la nube y conéctalo con la API',
    wrong: (after) => {
      const cache = everything(after.doc).find((item) => typeof item.id === 'string' && /redis/i.test(written(item)) && !Array.isArray(item.nodes));
      const zone = find(after.doc, 'nube');
      return all([cache, 'no hay Redis'], [cache && list(zone?.nodes).includes(cache), 'no está en la nube'], [cache && (edge(after.doc, 'api', cache.id) ?? edge(after.doc, cache.id, 'api')), 'no está unido a la API'], [keeps(after), 'se perdió algo']);
    },
  },
  {
    name: 'rename',
    text: SHOP,
    prompt: 'Cambia el nombre de la tienda web a «Portal de clientes»',
    wrong: (after) => all([nameOf(find(after.doc, 'web') ?? named(after.doc, /portal de clientes/i) ?? {}) === 'Portal de clientes', 'el nombre no cambió'], [edges(after.doc).length === 4, 'cambió una conexión']),
  },
  {
    name: 'delete',
    text: SHOP,
    prompt: 'Saca la cola, ya no la usamos',
    wrong: (after) => all([!find(after.doc, 'cola'), 'la cola sigue'], [edges(after.doc).length === 3, 'su conexión sigue'], [keeps(after, 'cola'), 'se perdió algo más']),
  },
  {
    name: 'transparent',
    text: SHOP,
    prompt: 'Pinta la pasarela de rojo pero medio transparente, que se vea lo de atrás',
    selection: ['pago'],
    wrong: (after) => {
      const look = written(find(after.doc, 'pago'));
      return all([/#[0-9a-f]{8}\b|"opacity":0?\.\d/.test(look) || /"class"/.test(look), 'no es transparente'], [keeps(after), 'se perdió algo']);
    },
  },
  {
    name: 'chosen-connection',
    text: SHOP,
    prompt: 'Hazla punteada y ponle «Cobra con tarjeta»',
    selection: ['api->pago'],
    wrong: (after) => {
      const chosen = edge(after.doc, 'api', 'pago');
      const others = edges(after.doc).filter((item) => item !== chosen);
      return all([/dashed|dotted/.test(written(chosen)), 'no es punteada'], [chosen?.label === 'Cobra con tarjeta', 'no tiene el texto'], [!others.some((item) => /dashed|dotted/.test(written(item))), 'cambió otra conexión']);
    },
  },
  {
    name: 'shared-style',
    text: SHOP,
    prompt: 'La API y la pasarela también son críticas: que se vean igual que la base de pedidos',
    wrong: (after) => all([/critico/.test(written(find(after.doc, 'api')?.class)), 'la API no usa el estilo'], [/critico/.test(written(find(after.doc, 'pago')?.class)), 'la pasarela no usa el estilo']),
  },
  {
    name: 'question',
    text: SHOP,
    prompt: '¿Qué pasa si se cae la cola?',
    wrong: (after) => all([!after.changed, 'cambió el archivo'], [/cola/i.test(after.answer) && after.answer.length > 40, 'no responde']),
  },
  {
    name: 'packet-travels',
    text: SHOP,
    prompt: 'Anima la compra: que un pedido viaje de la tienda a la API y de ahí a la base',
    wrong: (after) => {
      const paths = written(actionsOf(after.doc, 'send').map((item) => item.path ?? null));
      return all([paths !== '[]', 'nada viaja'], [/"web".*"api"/.test(paths) && /"api".*"db"/.test(paths), 'no hace ese camino'], [keeps(after), 'se perdió algo']);
    },
  },
  {
    name: 'animate-this',
    text: 'flow right\na "Pedido"\nb "Pago"\nc "Envío"\na -> b\nb -> c\n',
    prompt: 'Anima esto',
    wrong: (after) => all([after.doc.type === 'flow', 'cambió el tipo'], [after.doc.animate, 'no hay animación'], [keeps(after), 'se perdió algo'], [list(after.doc.nodes).length === 3 && edges(after.doc).length === 2, 'cambió el dibujo']),
  },
  {
    name: 'animate-sequence',
    text: SEQUENCE,
    prompt: 'Anima esto',
    wrong: (after) => all([after.doc.type === 'sequence', 'cambió el tipo'], [after.doc.animate, 'no hay animación'], [keeps(after), 'se perdió algo']),
  },
  {
    name: 'payload-and-failure',
    text: SHOP,
    prompt: 'Muestra dos casos: uno donde el cobro sale bien con 201 y otro donde la pasarela responde 402',
    wrong: (after) => all([list(after.doc.scenarios).length >= 2, 'no hay dos casos'], [/201/.test(written(after.doc.scenarios)) && /402/.test(written(after.doc)), 'faltan las respuestas'], [keeps(after), 'se perdió algo']),
  },
  {
    name: 'align',
    text: `${SHOP.replace('web "Tienda web" [tech: react]', 'web "Tienda web" [tech: react] @ 40,300').replace('pago "Pasarela" [kind: external-system]', 'pago "Pasarela" [kind: external-system] @ 900,120')}`,
    prompt: 'Alinea la tienda y la pasarela por arriba',
    selection: ['web', 'pago'],
    wrong: (after) => {
      const at = isObject(after.doc.positions) ? after.doc.positions : {};
      const [web, pago] = [at.web, at.pago];
      return all([isObject(web) && isObject(pago) && web.y === pago.y, 'no quedaron a la misma altura']);
    },
  },
  {
    name: 'translate',
    text: FLOW,
    prompt: 'Traduce todo el diagrama al inglés',
    wrong: (after) => all([!/llega|revisar|plazo|devolver|reembolso/i.test(after.text), 'queda texto en español'], [everything(after.doc).filter((item) => typeof item.id === 'string').length === 5, 'cambió el número de pasos']),
  },
  {
    name: 'missing-branch',
    text: FLOW,
    prompt: 'Falta qué pasa cuando no está en plazo: se le avisa al cliente y termina',
    wrong: (after) => {
      const no = edges(after.doc).find((item) => item.from === 'decide' && item.to !== 'paga');
      const notice = find(after.doc, String(no?.to));
      return all([no, 'no hay otro camino'], [/no/i.test(String(no?.label)), 'el camino no dice «no»'], [notice && edge(after.doc, notice.id, 'fin'), 'no termina'], [keeps(after), 'se perdió algo']);
    },
  },
  {
    name: 'sequence-failure',
    text: SEQUENCE,
    prompt: 'Agrega el caso en que la clave está mala y responde 401',
    wrong: (after) => all([/401/.test(written(after.doc.steps)), 'no está el 401'], [/200/.test(written(after.doc.steps)), 'se perdió el 200']),
  },
  {
    name: 'table-relation',
    text: TABLES,
    prompt: 'Cada pedido tiene varios productos. Crea lo que falta con sus claves',
    wrong: (after) => all([list(after.doc.entities).length >= 3, 'no hay tabla nueva'], [list(after.doc.relations).length >= 2, 'no hay relación nueva'], [keeps(after), 'se perdió algo']),
  },
  {
    name: 'chart-value',
    text: CHART,
    prompt: 'Febrero fue 21, y agrega abril con 15',
    wrong: (after) => all([written(list(after.doc.series)[0]?.values) === '[12,21,9,15]', 'los valores no son esos'], [/abr/.test(written(after.doc.categories)), 'no está abril']),
  },
  {
    name: 'gantt-delay',
    text: GANTT,
    prompt: 'La maqueta demora dos semanas y al final va un hito «Salida a producción»',
    wrong: (after) => {
      const last = named(after.doc, /salida a producci/i);
      return all([['2w', '10d', '14d'].includes(String(find(after.doc, 'maqueta')?.duration)), 'la duración no cambió'], [last?.milestone === true, 'no hay hito'], [/api/.test(written(last?.after)), 'el hito no va al final']);
    },
  },
  {
    name: 'big-file',
    text: BIG,
    prompt: 'Cambia el nombre del servicio 217 a «Cobros» y píntalo de verde',
    wrong: (after) => all([find(after.doc, 'svc217')?.title === 'Cobros', 'el nombre no cambió'], [/green|#[0-9a-f]{3,8}/.test(written(find(after.doc, 'svc217'))), 'no tiene color'], [keeps(after), 'se perdió algo'], [edges(after.doc).length === BIG_COUNT - 1, 'se perdió una conexión']),
  },
  {
    name: 'new-from-words',
    text: '',
    prompt: 'Dibuja un pipeline de datos: Kafka recibe eventos, Spark los procesa, quedan en S3 y se ven en Grafana',
    wrong: (after) => all([['kafka', 'spark', 's3', 'grafana'].every((word) => new RegExp(word, 'i').test(after.text)), 'falta una pieza'], [edges(after.doc).length >= 3, 'faltan conexiones']),
  },
  {
    name: 'new-chart',
    text: '',
    prompt: 'Hazme una torta con el uso de navegadores: Chrome 64, Safari 19, Firefox 6 y otros 11',
    wrong: (after) => all([after.doc.type === 'chart' && ['pie', 'donut'].includes(String(after.doc.kind)), 'no es una torta'], [['64', '19', '6', '11'].every((value) => new RegExp(`\\b${value}\\b`).test(written(after.doc.series))), 'faltan datos']),
  },
  {
    name: 'broken-file',
    text: SHOP.replace('api -> pago : Cobra', 'api -> pagos : Cobra').replace('[kind: queue]', '[kind: quue]'),
    prompt: 'Arregla los errores del archivo',
    wrong: (after) => all([edge(after.doc, 'api', 'pago'), 'la conexión sigue mala'], [find(after.doc, 'cola')?.kind === 'queue', 'el tipo sigue malo'], [edges(after.doc).length === 4, 'se perdió una conexión']),
  },
  {
    name: 'remembers',
    text: SHOP,
    past: [{ prompt: '¿Cuál es la pieza más delicada?', answer: 'La pasarela de pagos: si falla, nadie puede comprar.' }],
    prompt: 'Entonces píntala de rojo',
    wrong: (after) => all([/red|#[0-9a-f]{3,8}/.test(written(find(after.doc, 'pago'))), 'no pintó la pasarela'], [!/"red"/.test(written(find(after.doc, 'api'))), 'pintó otra']),
  },
  {
    name: 'icon',
    text: SHOP,
    prompt: 'Ponle el logo de Stripe a la pasarela',
    selection: ['pago'],
    wrong: (after) => all([/stripe/.test(written([find(after.doc, 'pago')?.icon ?? null, find(after.doc, 'pago')?.tech ?? null])), 'no tiene el logo']),
  },
  {
    name: 'group',
    text: SHOP,
    prompt: 'Mete la tienda web en una zona nueva que se llame «Internet»',
    wrong: (after) => all([list(named(after.doc, /^internet$/i)?.nodes).some((item) => item.id === 'web'), 'la tienda no está en Internet'], [edges(after.doc).length === 4, 'cambió una conexión']),
  },
  {
    name: 'explain-in-notes',
    text: SHOP,
    prompt: 'Agrega una nota al lado de la pasarela que diga que acepta tarjetas y transferencias',
    wrong: (after) => all([/transferencia/i.test(after.text), 'no hay nota'], [keeps(after), 'se perdió algo']),
  },
  {
    name: 'only-colours',
    text: SHOP,
    prompt: 'El naranjo de la marca ahora es #1d6fa5',
    wrong: (after) => all([isObject(after.doc.colors) && /#1d6fa5/i.test(written(after.doc.colors.marca)), 'el color no cambió'], [/critico/.test(written(find(after.doc, 'db')?.class)), 'se perdió el estilo'], [keeps(after), 'se perdió algo']),
  },
];
