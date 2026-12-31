import { Steps } from '../growth.js';
import { type Losses, pick } from '../shared.js';
import type { StStatement, StToken } from './syntax.js';
import { convertTexts } from '../../i18n/convert.js';

type ElementKind =
  | 'person' | 'softwareSystem' | 'container' | 'component' | 'element' | 'group'
  | 'deploymentEnvironment' | 'deploymentNode' | 'infrastructureNode' | 'containerInstance' | 'softwareSystemInstance';

export const STATIC_KINDS: ReadonlySet<ElementKind> = new Set(['person', 'softwareSystem', 'container', 'component', 'element']);

export interface StElement {
  index: number;
  kind: ElementKind;
  name: string;
  ident?: string;
  description?: string;
  technology?: string;
  tags: string[];
  external: boolean;
  parent?: StElement;
  children: StElement[];
  /** Element named by a container or software system instance. */
  instanceOf?: string;
  scope: string[];
}

export interface StRelation {
  from: string;
  to: string;
  /** Element whose block held the relationship, for implicit sources and scoped names. */
  owner?: StElement;
  scope: string[];
  description?: string;
  technology?: string;
  tags: string[];
}

interface Archetype {
  base: ElementKind;
  technology?: string;
  tags: string[];
}

const KEYWORDS: Readonly<Record<string, ElementKind>> = {
  person: 'person',
  softwaresystem: 'softwareSystem',
  container: 'container',
  component: 'component',
  element: 'element',
  group: 'group',
  enterprise: 'group',
  deploymentenvironment: 'deploymentEnvironment',
  deploymentnode: 'deploymentNode',
  infrastructurenode: 'infrastructureNode',
  containerinstance: 'containerInstance',
  softwaresysteminstance: 'softwareSystemInstance',
};

const VIEW_NAMES: Readonly<Record<string, string>> = {
  systemlandscape: 'systemLandscape', systemcontext: 'systemContext', container: 'container', component: 'component',
  dynamic: 'dynamic', deployment: 'deployment', filtered: 'filtered', custom: 'custom', image: 'image',
  styles: 'styles', theme: 'themes', themes: 'themes', branding: 'branding', terminology: 'terminology', properties: 'properties',
};

/** Directives whose block changes what is already in the model. */
const CHANGES = /^!(?:elements?|extend|ref|relationships?)$/;

/** Fields that an architecture has no place for. */
const LOST_FIELDS: ReadonlySet<string> = new Set(['url', 'properties', 'perspectives', 'instances', 'healthcheck', 'metadata']);

const ARROW = /^(?:->|--([\w.-]+)->)$/;

const splitTags = (s: string | undefined): string[] => (s ?? '').split(',').map((t) => t.trim()).filter(Boolean);

export class StModel {
  readonly elements: StElement[] = [];
  readonly relations: StRelation[] = [];
  readonly views = new Set<string>();
  title?: string;
  hierarchical = false;
  private readonly constants = new Map<string, string>();
  private readonly archetypes = new Map<string, Archetype>();
  private readonly relationArchetypes = new Map<string, { technology?: string; tags: string[] }>();
  private readonly byIdent = new Map<string, StElement>();
  private readonly byName = new Map<string, StElement>();
  private readonly steps = new Steps();

  constructor(private readonly losses: Losses) {}

  private str(token: StToken | undefined): string | undefined {
    if (!token) return undefined;
    return token.value.replace(/\$\{([\w.-]+)\}/g, (whole, name: string) => {
      const value = this.constants.get(name);
      if (value === undefined) {
        this.losses.add(convertTexts().structurizr.undefinedConstant(name));
        return whole;
      }
      this.steps.spend(value.length);
      return value;
    });
  }

  read(statements: readonly StStatement[]): void {
    const workspace = statements.find((s) => s.tokens[0]?.value.toLowerCase() === 'workspace');
    if (workspace) this.workspace(workspace);
    else if (statements.some((s) => s.tokens[0]?.value.toLowerCase() === 'model')) this.workspace({ tokens: [], children: [...statements], hasBlock: true, line: 1 });
    else this.model(statements, undefined, []);
  }

  private directive(s: StStatement): boolean {
    const word = s.tokens[0]?.value.toLowerCase() ?? '';
    if (!word.startsWith('!')) return false;
    if (word === '!identifiers') this.hierarchical = (s.tokens[1]?.value.toLowerCase() ?? '') === 'hierarchical';
    else if (word === '!constant' || word === '!const' || word === '!var') {
      const name = s.tokens[1]?.value;
      const value = this.str(s.tokens[2]);
      if (name && value !== undefined) this.constants.set(name, value);
    } else if (word === '!include') this.losses.add(convertTexts().structurizr.includes);
    else if (word === '!docs' || word === '!adrs' || word === '!decisions') this.losses.add(convertTexts().structurizr.docs);
    else if (CHANGES.test(word) && s.children.length > 0) {
      this.losses.add(convertTexts().structurizr.directiveBlock(s.tokens.map((t) => t.value).join(' ')));
    } else if (word !== '!impliedrelationships') this.losses.add(convertTexts().structurizr.directive(s.tokens[0]?.value ?? word));
    return true;
  }

  private workspace(ws: StStatement): void {
    const args = ws.tokens.slice(1).filter((t) => t.kind === 'string');
    if (ws.tokens[1]?.value.toLowerCase() === 'extends') this.losses.add(convertTexts().structurizr.extendsWorkspace);
    const name = this.str(args[0]);
    if (name) this.title = name;
    for (const s of ws.children) {
      if (this.directive(s)) continue;
      const word = s.tokens[0]?.value.toLowerCase() ?? '';
      if (word === 'name' && !this.title) this.title = this.str(s.tokens[1]);
      else if (word === 'model') this.model(s.children, undefined, []);
      else if (word === 'views') this.readViews(s.children);
      else if (LOST_FIELDS.has(word)) this.losses.add(convertTexts().structurizr.field(s.tokens[0]?.value ?? word));
    }
  }

  private readViews(statements: readonly StStatement[]): void {
    for (const s of statements) {
      const word = s.tokens[0]?.value.toLowerCase() ?? '';
      const view = pick(VIEW_NAMES, word);
      if (view) this.views.add(view);
    }
  }

  private model(statements: readonly StStatement[], parent: StElement | undefined, scope: string[]): void {
    for (const s of statements) {
      if (this.directive(s)) continue;
      const tokens = s.tokens;
      const arrowAt = tokens.findIndex((t) => t.kind === 'word' && ARROW.test(t.value));
      if (arrowAt !== -1) {
        this.relation(s, arrowAt, parent, scope);
        continue;
      }
      const word = tokens[0]?.value.toLowerCase() ?? '';
      if (word === 'archetypes') {
        this.readArchetypes(s.children);
        continue;
      }
      const assigned = tokens[1]?.value === '=' ? tokens[0]?.value : undefined;
      const rest = assigned !== undefined ? tokens.slice(2) : tokens;
      const keyword = rest[0]?.value ?? '';
      const kind = pick(KEYWORDS, keyword.toLowerCase()) ?? this.archetypes.get(keyword.toLowerCase())?.base;
      if (kind) {
        this.element(s, kind, keyword, assigned, rest.slice(1), parent, scope);
        continue;
      }
      if (parent && this.property(parent, word, tokens.slice(1), s)) continue;
      if (LOST_FIELDS.has(word)) {
        this.losses.add(convertTexts().structurizr.field(tokens[0]?.value ?? word));
        continue;
      }
      if (word === 'views') {
        this.readViews(s.children);
        continue;
      }
      if (word) this.losses.add(convertTexts().structurizr.statement(tokens[0]?.value ?? word));
    }
  }

  private property(el: StElement, word: string, args: readonly StToken[], s: StStatement): boolean {
    if (word === 'description') el.description = this.str(args[0]);
    else if (word === 'technology') el.technology = this.str(args[0]);
    else if (word === 'tags' || word === 'tag') el.tags.push(...args.flatMap((t) => splitTags(this.str(t))));
    else if (word === 'location') el.external ||= (args[0]?.value.toLowerCase() ?? '') === 'external';
    else if (LOST_FIELDS.has(word)) {
      // One instance is what a node is when it says nothing.
      if (word !== 'instances' || this.str(args[0]) !== '1') this.losses.add(convertTexts().structurizr.field(s.tokens[0]?.value ?? word));
    } else return s.tokens.length === 0;
    return true;
  }

  /** The tags of a definition, for one more that takes them. */
  private taken(tags: readonly string[] = []): string[] {
    this.steps.spend(tags.length);
    return [...tags];
  }

  private readArchetypes(statements: readonly StStatement[]): void {
    for (const s of statements) {
      const name = s.tokens[0]?.value.toLowerCase();
      const baseWord = s.tokens[2]?.value ?? '';
      if (!name || s.tokens[1]?.value !== '=') continue;
      const technology = this.str(s.children.find((c) => c.tokens[0]?.value.toLowerCase() === 'technology')?.tokens[1]);
      const tags = s.children.filter((c) => /^tags?$/i.test(c.tokens[0]?.value ?? '')).flatMap((c) => c.tokens.slice(1).flatMap((t) => splitTags(this.str(t))));
      if (baseWord === '->' || ARROW.test(baseWord)) {
        this.relationArchetypes.set(name, { ...(technology ? { technology } : {}), tags });
        continue;
      }
      const parentArchetype = this.archetypes.get(baseWord.toLowerCase());
      const base = pick(KEYWORDS, baseWord.toLowerCase()) ?? parentArchetype?.base;
      if (!base) continue;
      const tech = technology ?? parentArchetype?.technology;
      this.archetypes.set(name, { base, ...(tech ? { technology: tech } : {}), tags: [...this.taken(parentArchetype?.tags), ...tags] });
    }
  }

  private register(ident: string, el: StElement, scope: readonly string[]): void {
    const keys = this.hierarchical && scope.length > 0 ? [[...scope, ident].join('.'), ident] : [ident];
    for (const key of keys) {
      const k = key.toLowerCase();
      if (key === keys[0] && this.byIdent.has(k)) this.losses.add(convertTexts().structurizr.repeatedIdentifier(key));
      if (key === keys[0] || !this.byIdent.has(k)) this.byIdent.set(k, el);
    }
  }

  private element(s: StStatement, kind: ElementKind, keyword: string, ident: string | undefined, args: readonly StToken[], parent: StElement | undefined, scope: string[]): void {
    const archetype = this.archetypes.get(keyword.toLowerCase());
    const values = args.map((t) => this.str(t));
    const el: StElement = { index: this.elements.length, kind, name: '', tags: this.taken(archetype?.tags), external: false, children: [], scope };
    if (archetype?.technology) el.technology = archetype.technology;
    const [a, b, c, d, instances] = values;
    if (kind === 'containerInstance' || kind === 'softwareSystemInstance') {
      el.instanceOf = args[0]?.value ?? '';
      el.name = el.instanceOf;
      el.tags.push(...splitTags(c));
    } else if (kind === 'container' || kind === 'component' || kind === 'deploymentNode' || kind === 'infrastructureNode') {
      el.name = a ?? '';
      if (b) el.description = b;
      if (c) el.technology = c;
      el.tags.push(...splitTags(d));
      if (kind === 'deploymentNode' && instances && instances !== '1') this.losses.add(convertTexts().structurizr.field('instances'));
    } else if (kind === 'element') {
      el.name = a ?? '';
      if (b) el.technology = b;
      if (c) el.description = c;
      el.tags.push(...splitTags(d));
    } else {
      el.name = a ?? '';
      if (b && kind !== 'group' && kind !== 'deploymentEnvironment') el.description = b;
      el.tags.push(...splitTags(c));
    }
    if (ident !== undefined) el.ident = ident;
    if (parent) {
      el.parent = parent;
      parent.children.push(el);
    }
    this.elements.push(el);
    if (el.name && !this.byName.has(el.name.toLowerCase())) this.byName.set(el.name.toLowerCase(), el);
    if (ident !== undefined) this.register(ident, el, scope);
    const childScope = ident !== undefined && kind !== 'group' ? [...scope, ident] : scope;
    this.model(s.children, el, childScope);
  }

  private relation(s: StStatement, arrowAt: number, owner: StElement | undefined, scope: string[]): void {
    const tokens = s.tokens;
    const start = tokens[1]?.value === '=' ? 2 : 0;
    const words = (list: readonly StToken[]): string | undefined => {
      const stop = list.findIndex((t) => t.kind !== 'word');
      const taken = (stop === -1 ? list : list.slice(0, stop)).map((t) => t.value);
      return taken.length > 0 ? taken.join(' ') : undefined;
    };
    const sourceToken = arrowAt > start ? words(tokens.slice(start, arrowAt)) : undefined;
    const archetypeName = ARROW.exec(tokens[arrowAt]?.value ?? '')?.[1];
    const archetype = archetypeName ? this.relationArchetypes.get(archetypeName.toLowerCase()) : undefined;
    if (archetypeName && !archetype) this.losses.add(convertTexts().structurizr.unknownArchetype(archetypeName));
    const targetWords = tokens.slice(arrowAt + 1);
    const target = words(targetWords);
    const firstValue = targetWords.findIndex((t) => t.kind !== 'word');
    const from = sourceToken === undefined || sourceToken.toLowerCase() === 'this' ? (owner ? '\u0000this' : undefined) : sourceToken;
    if (from === undefined || target === undefined) {
      this.losses.add(convertTexts().structurizr.incompleteRelation(s.line));
      return;
    }
    const values = (firstValue === -1 ? [] : targetWords.slice(firstValue)).map((t) => this.str(t));
    const [description, technology, tags] = values;
    const rel: StRelation = { from, to: target, scope, tags: [...this.taken(archetype?.tags), ...splitTags(tags)] };
    if (owner) rel.owner = owner;
    if (description) rel.description = description;
    const tech = technology ?? archetype?.technology;
    if (tech) rel.technology = tech;
    for (const c of s.children) {
      const word = c.tokens[0]?.value.toLowerCase() ?? '';
      if (word === 'description') rel.description = this.str(c.tokens[1]);
      else if (word === 'technology') rel.technology = this.str(c.tokens[1]);
      else if (word === 'tags' || word === 'tag') rel.tags.push(...c.tokens.slice(1).flatMap((t) => splitTags(this.str(t))));
      else if (LOST_FIELDS.has(word)) this.losses.add(convertTexts().structurizr.field(c.tokens[0]?.value ?? word));
      else if (word) this.losses.add(convertTexts().structurizr.statement(c.tokens[0]?.value ?? word));
    }
    this.relations.push(rel);
  }

  /** The element a reference names, looking first in the scope where the reference was written. */
  lookup(ref: string, rel?: StRelation): StElement | undefined {
    if (ref === '\u0000this') return rel?.owner;
    const r = ref.toLowerCase();
    const scope = rel?.scope ?? [];
    for (let depth = scope.length; depth > 0; depth--) {
      const hit = this.byIdent.get([...scope.slice(0, depth), r].join('.').toLowerCase());
      if (hit) return hit;
    }
    return this.byIdent.get(r) ?? this.byName.get(r);
  }
}
