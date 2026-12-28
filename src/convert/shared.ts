import type { z } from 'zod';
import type { LocalIcon } from 'oak-format/engine/icons.js';
import { stripMarks } from 'oak-format/engine/model/search.js';
import { TECH } from 'oak-format/engine/tech.js';
import type { EdgeLine } from 'oak-format/engine/specs/style.js';
import type {
  ArchNodeSchema,
  ArchSpecSchema,
  ArchZoneSchema,
  ChartSpecSchema,
  ClassSpecSchema,
  EdgeSchema,
  ErSpecSchema,
  FlowSpecSchema,
  GanttSpecSchema,
  GitGraphSpecSchema,
  MindmapSpecSchema,
  SequenceSpecSchema,
  StateSpecSchema,
} from 'oak-format/engine/types.js';
import { convertTexts } from '../i18n/convert.js';

export type FlowInput = z.input<typeof FlowSpecSchema>;
export type FlowNodeInput = NonNullable<FlowInput['nodes']>[number];
export type FlowLaneInput = NonNullable<FlowInput['lanes']>[number];
export type EdgeInput = z.input<typeof EdgeSchema>;
export type ArchInput = z.input<typeof ArchSpecSchema>;
export type ArchNodeInput = z.input<typeof ArchNodeSchema>;
export type ArchZoneInput = z.input<typeof ArchZoneSchema>;
export type GanttInput = z.input<typeof GanttSpecSchema>;
export type GanttTaskInput = GanttInput['sections'][number]['tasks'][number];
export type SequenceInput = z.input<typeof SequenceSpecSchema>;
export type ErInput = z.input<typeof ErSpecSchema>;
export type ClassInput = z.input<typeof ClassSpecSchema>;
export type StateInput = z.input<typeof StateSpecSchema>;
export type MindmapInput = z.input<typeof MindmapSpecSchema>;
export type GitGraphInput = z.input<typeof GitGraphSpecSchema>;
export type ChartInput = z.input<typeof ChartSpecSchema>;

/** The dash of each line in Mermaid, which has only numbers. */
export const MERMAID_DASH: Record<EdgeLine, string> = { solid: '0', dashed: '6 4', dotted: '2 4' };

/** Nobody reads more notes than these, nor a longer one: it has a name of the text inside. */
const MOST_NOTES = 500;
const NOTE_MAX = 1000;
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 3)}…` : text);

/** Deduplicated, ordered list of notes, in the editor language, about what a conversion could not carry over. */
export class Losses {
  private readonly counts = new Map<string, number>();

  add(message: string): void {
    const isFull = this.counts.size >= MOST_NOTES;
    if (isFull && message.length > NOTE_MAX) return;
    const note = cut(message, NOTE_MAX);
    const count = this.counts.get(note) ?? 0;
    if (count > 0 || !isFull) this.counts.set(note, count + 1);
  }

  /** Notes a source line that could not be read. */
  skipped(line: string): void {
    this.add(convertTexts().common.skippedLine(cut(line.trim(), 60)));
  }

  list(): string[] {
    return [...this.counts].map(([message, n]) => (n > 1 ? convertTexts().common.repeated(message, n) : message));
  }
}

/** `stripMarks` for any text: it sorts the marks of each letter one by one, and no writing has more than 30 in a row. */
export const withoutMarks = (text: string): string => stripMarks(text.replace(/(\p{M}{30})\p{M}+/gu, '$1'));

/** A valid spec id (letters, digits, `_ . -`) from any name. */
export function toId(raw: string, fallback = 'n'): string {
  const id = withoutMarks(raw.trim())
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^[_.-]+|(?<![_.-])[_.-]+$/g, '');
  return id || fallback;
}

/** Hands out unique ids; the same source key always gets the same id. */
export class IdPool {
  private readonly used = new Set<string>();
  private readonly byKey = new Map<string, string>();
  /** The number to try next for each base that is taken. */
  private readonly next = new Map<string, number>();

  id(key: string, fallback = 'n'): string {
    const known = this.byKey.get(key);
    if (known !== undefined) return known;
    const id = this.fresh(toId(key, fallback));
    this.byKey.set(key, id);
    return id;
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  fresh(base: string): string {
    let id = base;
    let n = this.next.get(base) ?? 2;
    for (; this.used.has(id); n++) id = `${base}-${n}`;
    if (id !== base) this.next.set(base, n);
    this.used.add(id);
    return id;
  }
}

/** Own-property lookup, safe for keys read from user text ("constructor", "toString"). */
export function pick<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export const oneLine = (s: string): string => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(' ');

export const START_WORDS = /^(start|inicio|begin|comienzo|comenzar|empezar)\b/i;
export const END_WORDS = /^(end|fin|final|stop|done|terminar|termina|finish|exit|salida)\b/i;

export function unquote(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && (t[0] === '"' || t[0] === "'") && t.at(-1) === t[0]) return t.slice(1, -1);
  return t;
}

/* ---------- technology guessing ---------- */

const PROVIDERS: Record<string, string[]> = { aws: ['aws', 'amazon'], gcp: ['gcp', 'google', 'google cloud'], azure: ['azure', 'microsoft azure'] };

const EXTRA_ALIASES: Record<string, string[]> = {
  postgres: ['postgres', 'postgresql', 'psql'],
  mongodb: ['mongo', 'mongodb'],
  sqlserver: ['sql server', 'mssql', 'microsoft sql server'],
  oracle: ['oracle', 'oracle db'],
  elasticsearch: ['elastic', 'elasticsearch', 'elastic search'],
  kubernetes: ['k8s', 'kubernetes'],
  nodejs: ['node.js', 'nodejs'],
  nextjs: ['next.js', 'nextjs'],
  vue: ['vue.js', 'vuejs'],
  dotnet: ['.net', 'asp.net', 'dotnet', 'c#'],
  spring: ['spring', 'spring boot', 'spring mvc'],
  go: ['golang'],
  kafka: ['apache kafka', 'kafka'],
  rabbitmq: ['rabbit mq', 'rabbitmq'],
  argocd: ['argo cd', 'argocd'],
  opentelemetry: ['otel', 'opentelemetry'],
  githubactions: ['github actions'],
  'aws.alb': ['elb', 'alb', 'elastic load balancer', 'elastic load balancing', 'aws load balancer'],
  'aws.route53': ['route 53', 'route53'],
  'aws.s3': ['s3', 'amazon s3', 'aws s3'],
  'aws.rds': ['rds', 'amazon rds', 'rds mysql instance'],
  'aws.lambda': ['lambda', 'aws lambda', 'lambda function'],
  'aws.dynamodb': ['dynamo', 'dynamodb', 'dynamo db'],
  'aws.apigateway': ['aws api gateway', 'amazon api gateway'],
  'aws.ec2': ['ec2', 'amazon ec2'],
  'gcp.pubsub': ['pub sub', 'pubsub', 'cloud pub sub', 'google pub sub'],
  'gcp.gcs': ['gcs', 'cloud storage', 'google cloud storage'],
  'gcp.cloudsql': ['cloud sql', 'cloudsql'],
  'gcp.cloudrun': ['cloud run', 'cloudrun'],
  'gcp.functions': ['cloud functions', 'cloud function'],
  'gcp.gke': ['gke', 'google kubernetes engine'],
  'gcp.compute': ['compute engine', 'gce'],
  'gcp.vertexai': ['vertex ai', 'vertexai'],
  'gcp.bigquery': ['bigquery', 'big query'],
  'gcp.apigateway': ['gcp api gateway', 'google api gateway'],
  'azure.functions': ['azure functions', 'azure function'],
  'azure.cosmosdb': ['cosmos db', 'cosmosdb', 'azure cosmos db'],
  'azure.blob': ['blob storage', 'azure blob', 'azure blob storage', 'azure storage'],
  'azure.entra': ['entra id', 'azure ad', 'azure active directory'],
  'azure.aks': ['aks', 'azure kubernetes service'],
  'azure.sql': ['azure sql', 'azure sql database'],
  'azure.servicebus': ['service bus', 'servicebus', 'azure service bus'],
  'azure.eventhubs': ['event hubs', 'event hub', 'eventhubs'],
  'azure.apim': ['api management', 'apim'],
  'azure.keyvault': ['key vault', 'keyvault'],
  'azure.appservice': ['app service', 'appservice', 'azure app service'],
  'azure.frontdoor': ['front door', 'frontdoor'],
  'azure.vm': ['azure vm', 'azure virtual machine', 'azure virtual machines'],
};

/** Generic catalog entries match only the whole name ("Database", "Cola"), never a word inside it. */
const GENERIC_ALIASES: Record<string, string[]> = {
  db: ['database', 'db', 'base de datos', 'bd', 'relational database', 'sql database'],
  user: ['user', 'usuario', 'person', 'persona', 'customer', 'cliente', 'actor'],
  browser: ['browser', 'web browser', 'navegador'],
  mobile: ['mobile', 'mobile app', 'app movil', 'movil'],
  queue: ['queue', 'cola', 'message queue'],
  cache: ['cache', 'cache layer'],
  storage: ['storage', 'object storage', 'almacenamiento'],
  api: ['api', 'rest api'],
  server: ['server', 'servidor', 'web server'],
  service: ['service', 'servicio', 'microservice'],
  file: ['file', 'archivo'],
  mail: ['mail', 'email', 'e mail', 'correo', 'smtp'],
  cron: ['cron', 'scheduler', 'cron job'],
  erp: ['erp', 'sap'],
  ai: ['ai', 'llm', 'modelo de ia', 'ai model'],
  dashboard: ['dashboard'],
  vm: ['vm', 'virtual machine', 'maquina virtual'],
  topic: ['topic', 'topico'],
  datacenter: ['datacenter', 'data center'],
};

/** Catalog words that are also everyday words: they match only when they are the whole name. */
const EXACT_ONLY = new Set(['go', 'apache', 'spark', 'vault', 'helm', 'kong', 'envoy', 'flink', 'pulsar', 'nats', 'glue', 'composer', 'workflows', 'lb', 'node', 'scale', 'store', 'device', 'pos', 'sftp', 'windows', 'monitoring', 'logging', 'iam', 'vpc', 'vpn', 'firewall', 'balanceador']);

export function normalizeName(s: string): string {
  return stripMarks(s.toLowerCase())
    .replace(/[^a-z0-9.#+]+/g, ' ')
    .replace(/\.(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Alias {
  phrase: string;
  key: string;
  exact: boolean;
}

interface RankedAlias extends Alias {
  /** Its place in the table, where longer phrases go first: the lowest one wins. */
  rank: number;
}

interface AliasTable {
  byPhrase: ReadonlyMap<string, RankedAlias>;
  /** How many words the longest phrase that may be part of a name has. */
  longest: number;
}

let aliasTable: AliasTable | undefined;

const wordCount = (phrase: string): number => phrase.split(' ').length;

function aliases(): AliasTable {
  if (aliasTable) return aliasTable;
  const auto = new Map<string, Set<string>>();
  const put = (phrase: string, key: string): void => {
    const p = normalizeName(phrase);
    if (!p) return;
    const keys = auto.get(p) ?? new Set<string>();
    keys.add(key);
    auto.set(p, keys);
  };
  for (const tech of TECH.values()) {
    if (tech.category === 'Genéricos') continue;
    const [prefix, rest] = tech.key.includes('.') ? tech.key.split('.') : [undefined, tech.key];
    put(tech.title, tech.key);
    if (rest && rest.length >= 3) put(rest, tech.key);
    for (const p of prefix ? (PROVIDERS[prefix] ?? []) : []) {
      put(`${p} ${tech.title}`, tech.key);
      if (rest) put(`${p} ${rest}`, tech.key);
    }
  }
  const table = new Map<string, Alias>();
  for (const [phrase, keys] of auto) {
    const plainKeys = [...keys].filter((k) => !k.includes('.'));
    const key = keys.size === 1 ? [...keys][0] : plainKeys.length === 1 ? plainKeys[0] : undefined;
    if (key !== undefined) table.set(phrase, { phrase, key, exact: EXACT_ONLY.has(phrase) });
  }
  for (const [key, list] of Object.entries(EXTRA_ALIASES)) {
    for (const a of list) {
      const phrase = normalizeName(a);
      table.set(phrase, { phrase, key, exact: EXACT_ONLY.has(phrase) });
    }
  }
  for (const [key, list] of Object.entries(GENERIC_ALIASES)) {
    if (!TECH.has(key)) continue;
    for (const a of list) {
      const phrase = normalizeName(a);
      if (!table.has(phrase)) table.set(phrase, { phrase, key, exact: true });
    }
  }
  const known = [...table.values()].filter((a) => TECH.has(a.key)).sort((a, b) => b.phrase.length - a.phrase.length);
  aliasTable = {
    byPhrase: new Map(known.map((a, rank) => [a.phrase, { ...a, rank }])),
    longest: Math.max(...known.filter((a) => !a.exact).map((a) => wordCount(a.phrase))),
  };
  return aliasTable;
}

/** The best known phrase in `name`, a normalized text: the whole of it, or some of its words in a row. */
function aliasIn(name: string): RankedAlias | undefined {
  const { byPhrase, longest } = aliases();
  const whole = byPhrase.get(name);
  if (whole) return whole;
  const words = name.split(' ');
  let best: RankedAlias | undefined;
  for (let at = 0; at < words.length; at++) {
    let phrase = '';
    for (const word of words.slice(at, at + longest)) {
      phrase = phrase ? `${phrase} ${word}` : word;
      const found = byPhrase.get(phrase);
      if (found && !found.exact && (!best || found.rank < best.rank)) best = found;
    }
  }
  return best;
}

/** A name of a product is in the first words, if it is there. */
const GUESSED_LETTERS = 500;

/** Best catalog key for well-known product names found in the texts (first text wins), or undefined. */
export function guessTech(...texts: (string | undefined)[]): string | undefined {
  for (const raw of texts) {
    if (!raw) continue;
    const found = aliasIn(normalizeName(raw.slice(0, GUESSED_LETTERS)));
    if (found) return found.key;
  }
  return undefined;
}

export interface ArchNodeHints {
  /** Extra texts to look for a technology in (technology column, tags, icon names). */
  techText?: (string | undefined)[];
  icon?: LocalIcon;
  lines?: string[];
}

/** Architecture node keeping the source title, with a catalog technology when one is recognizable. */
export function archNode(id: string, title: string, hints: ArchNodeHints = {}): ArchNodeInput {
  const tech = guessTech(title, ...(hints.techText ?? []));
  const node: ArchNodeInput = { id, title };
  if (tech) node.tech = tech;
  else if (hints.icon) node.icon = hints.icon;
  if (hints.lines && hints.lines.length > 0) node.lines = hints.lines;
  return node;
}

/**
 * Edges may only join nodes: an end that names a container (lane, zone) moves to that container's first node.
 * Edges left pointing at nothing, or looping onto themselves after the move, are dropped.
 */
export function redirectContainerEnds(edges: EdgeInput[], nodeIds: ReadonlySet<string>, firstNodeOf: ReadonlyMap<string, string | undefined>, losses: Losses): EdgeInput[] {
  const out: EdgeInput[] = [];
  for (const e of edges) {
    const ends = [e.from, e.to].map((end) => {
      if (nodeIds.has(end)) return end;
      if (!firstNodeOf.has(end)) return undefined;
      const first = firstNodeOf.get(end);
      if (first !== undefined) losses.add(convertTexts().edges.redirected(end, first));
      return first;
    });
    const [from, to] = ends;
    if (from === undefined || to === undefined) {
      losses.add(convertTexts().edges.endNotNode(e.from, e.to));
      continue;
    }
    if (from === to && e.from !== e.to) {
      losses.add(convertTexts().edges.sameGroup(e.from, e.to));
      continue;
    }
    out.push({ ...e, from, to });
  }
  return out;
}
