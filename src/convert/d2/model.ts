import { Steps } from '../growth.js';
import { type Losses, oneLine, unquote } from '../shared.js';
import { MAX_DEPTH, type D2Name, type D2Op, type D2Statement } from './reader.js';
import { convertTexts } from '../../i18n/convert.js';

export interface D2Shape {
  /** The name as it was written first; names match without case. */
  name: string;
  /** The dotted path as it was written where the shape appeared first, or its end when it is long. */
  path: string;
  /** Only the drawing itself has none. */
  parent?: D2Shape;
  /** By lower-case name, in the order of appearance. */
  children: Map<string, D2Shape>;
  label?: string;
  shape?: string;
  iconUrl?: string;
  near?: string;
  constraints: string[];
  /** Shapes and connections share one count, so their written order can be compared. */
  order: number;
}

interface D2Edge {
  from: D2Shape;
  to: D2Shape;
  /** The columns that it joins, when its ends are tables. */
  fromColumn?: string;
  toColumn?: string;
  op: D2Op;
  label?: string;
  dashed: boolean;
  order: number;
}

/** A shape as the text reaches it: `API` and `api` are one shape, but its children take their path from the spelling. */
interface Scope {
  shape: D2Shape;
  path: string;
  /** How many shapes it is inside of. */
  depth: number;
  outer?: Scope;
}

/** Each shape has the path of the one that holds it, so a long name would be there again for all of them. */
const PATH_MAX = 1000;

interface Place {
  scope: Scope;
  /** The names to go down from the scope; `_` is already solved. */
  names: readonly D2Name[];
}

/** The words that D2 keeps for itself as keys. Those that go inside `style` are plain names outside it. */
const KEYWORDS: ReadonlySet<string> = new Set([
  // what a shape is and says
  'shape', 'label', 'icon', 'tooltip', 'link', 'class', 'constraint', 'style',
  // size and place
  'width', 'height', 'near', 'top', 'left', 'direction',
  'grid-rows', 'grid-columns', 'grid-gap', 'vertical-gap', 'horizontal-gap',
  // the ends of a connection
  'source-arrowhead', 'target-arrowhead',
  // the file: its definitions and its boards
  'vars', 'classes', 'layers', 'scenarios', 'steps',
]);
/** Keywords that hold fields of their own, so `style.fill` is still about the style. */
const HOLDERS: ReadonlySet<string> = new Set(['style', 'source-arrowhead', 'target-arrowhead', 'vars', 'classes', 'layers', 'scenarios', 'steps']);

/** Undefined for a name of the user, as all quoted names are. */
function keywordOf(name: D2Name | undefined): string | undefined {
  if (!name || name.quoted) return undefined;
  const word = name.text.toLowerCase();
  return KEYWORDS.has(word) ? word : undefined;
}

const dotted = (path: readonly D2Name[]): string => path.map((n) => n.text).join('.');

/** The field that a path names: `label.near` says where the label goes, it is not the label. */
function fieldOf(path: readonly D2Name[]): string | undefined {
  const key = keywordOf(path[0]);
  return key === undefined || path.length === 1 || HOLDERS.has(key) ? key : dotted(path);
}

const isGlob = (name: D2Name): boolean => !name.quoted && name.text.includes('*');

/** `@file` or `...@file`: the dots of the second read as empty names. */
function isImport(path: readonly D2Name[]): boolean {
  const first = path.find((n) => n.text !== '');
  return first !== undefined && !first.quoted && first.text.startsWith('@');
}

/** A connection or a shape, and not a field of the box that holds it. */
function isContent(s: D2Statement): boolean {
  const first = s.paths[0]?.[0];
  return s.ops.length > 0 || (first !== undefined && keywordOf(first) === undefined);
}

/** The value `null` takes a thing away; in quotes it is only a word. */
const isNull = (s: D2Statement): boolean => s.value === 'null' && s.quote === undefined && !s.blockString;

/** The items of `[a; b]`, or the only one of `a`. */
const listOf = (value: string | undefined): string[] => (value ?? '').replace(/[[\]]/g, '').split(/[;\n]/).map(unquote).filter(Boolean);

/** The first line of a block string that has content, without its Markdown marks. */
function firstLine(raw: string): string {
  for (const line of raw.split('\n')) {
    const text = line.replace(/^\s*(?:(?:#{1,6}|>|[-*+]|\d+\.)\s+)*/, '').replace(/[*`]+|\b_+|(?<!_)_+\b/g, '').trim();
    if (text) return text;
  }
  return '';
}

/** The shapes, the connections and the settings that a tree of D2 statements describes. */
export class D2Model {
  /** The drawing itself, which holds the root shapes. */
  private readonly drawing: D2Shape = { name: '', path: '', children: new Map(), constraints: [], order: 0 };
  private readonly top: Scope = { shape: this.drawing, path: '', depth: 0 };
  /** Every shape; a parent always comes before its children. */
  readonly shapes = new Set<D2Shape>();
  readonly edges = new Set<D2Edge>();
  /** The connections of each shape, so what goes away does not look through all of them. */
  private readonly touching = new Map<D2Shape, Set<D2Edge>>();
  direction?: string;
  title?: string;
  sequence = false;
  private readonly classes = new Map<string, D2Statement[]>();
  private readonly applying = new Set<string>();
  private readonly steps = new Steps();
  private count = 0;

  constructor(private readonly losses: Losses) {}

  get roots(): D2Shape[] {
    return [...this.drawing.children.values()];
  }

  read(statements: readonly D2Statement[], scope = this.top): void {
    for (const s of statements) {
      const path = s.paths[0] ?? [];
      if (s.spread) this.losses.add(convertTexts().d2.variables);
      else if (s.reference) this.losses.add(convertTexts().d2.edgeRefs);
      else if (s.ops.length > 0) this.connection(s, scope);
      else if (isImport(path)) this.losses.add(convertTexts().d2.fileImports);
      else if (path.some(isGlob)) this.losses.add(convertTexts().d2.globDeclarations);
      else this.declaration(s, path, scope);
    }
  }

  private declaration(s: D2Statement, path: readonly D2Name[], scope: Scope): void {
    const field = path.findIndex((n) => keywordOf(n) !== undefined);
    const place = this.locate(field === -1 ? path : path.slice(0, field), scope);
    if (!place) this.losses.add(convertTexts().d2.declarationOutside);
    else if (field === -1) this.box(s, place);
    else {
      const { shape } = this.enter(place);
      if (s.value?.startsWith('@')) this.losses.add(convertTexts().d2.fileImports);
      else if (shape === this.drawing) this.drawingField(path.slice(field), s);
      else this.shapeField(shape, path.slice(field), s);
    }
  }

  private box(s: D2Statement, place: Place): void {
    const block = s.block ?? [];
    if (isNull(s) && place.names.length > 0) {
      const gone = this.known(place);
      if (gone) this.erase(gone);
      return;
    }
    const scope = this.enter(place);
    if (this.sequence && scope.shape.parent === this.drawing && block.some(isContent)) {
      this.losses.add(convertTexts().d2.sequenceGroups);
      this.ungroup(scope.shape);
      this.read(block.filter(isContent));
      return;
    }
    if (scope.shape !== this.drawing) this.setLabel(scope.shape, s);
    this.read(block, scope);
  }

  private connection(s: D2Statement, scope: Scope): void {
    if (s.paths.some((path) => path.some(isGlob))) {
      this.losses.add(convertTexts().d2.globEdges);
      return;
    }
    const places: Place[] = [];
    for (const path of s.paths) {
      const place = this.locate(path, scope);
      if (!place || (place.scope.shape === this.drawing && place.names.length === 0)) {
        this.losses.add(convertTexts().d2.edgeOutside);
        return;
      }
      places.push(place);
    }
    const ends = places.map((place) => this.enter(place).shape);
    const link: Pick<D2Edge, 'label' | 'dashed'> = { label: this.textOf(s), dashed: false };
    for (const field of s.block ?? []) this.linkField(link, field.paths[0] ?? [], field);
    for (const [i, op] of s.ops.entries()) {
      const from = ends[i];
      const to = ends[i + 1];
      if (!from || !to) continue;
      const edge: D2Edge = { from, to, op, ...link, order: ++this.count };
      this.edges.add(edge);
      this.touch(edge);
    }
  }

  private touch(edge: D2Edge): void {
    for (const end of [edge.from, edge.to]) this.touching.set(end, (this.touching.get(end) ?? new Set()).add(edge));
  }

  private edgesOf(shapes: Iterable<D2Shape>): D2Edge[] {
    const found = new Set<D2Edge>();
    for (const shape of shapes) for (const edge of this.touching.get(shape) ?? []) if (this.edges.has(edge)) found.add(edge);
    return [...found].sort((a, b) => a.order - b.order);
  }

  /** Inside a group the names are those of the participants, so what the messages before it say of its parts is said of them. */
  private ungroup(group: D2Shape): void {
    const inner = new Map<D2Shape, readonly D2Name[]>();
    const collect = (shape: D2Shape, path: readonly D2Name[]): void => {
      for (const child of shape.children.values()) {
        const at = [...path, { text: child.name, quoted: true }];
        inner.set(child, at);
        collect(child, at);
      }
    };
    collect(group, []);
    let isParticipant = false;
    const outside = (end: D2Shape): D2Shape => {
      isParticipant ||= end === group;
      const names = inner.get(end);
      return names ? this.enter({ scope: this.top, names }).shape : end;
    };
    for (const e of this.edgesOf([group, ...inner.keys()])) {
      e.from = outside(e.from);
      e.to = outside(e.to);
      this.touch(e);
    }
    if (isParticipant) for (const child of [...group.children.values()]) this.remove(child);
    else this.remove(group);
  }

  private linkField(link: Pick<D2Edge, 'label' | 'dashed'>, path: readonly D2Name[], s: D2Statement): void {
    const key = fieldOf(path);
    if (key === 'label') link.label = this.textOf(s) ?? link.label;
    else if (key === 'style' && path.length > 1) this.linkStyle(link, path.slice(1), s);
    else if (key === 'style') for (const style of s.block ?? []) this.linkStyle(link, style.paths[0] ?? [], style);
    else if (/^(?:source|target)-arrowhead/i.test(path[0]?.text ?? '')) this.losses.add(convertTexts().d2.arrowheads);
    else this.losses.add(convertTexts().d2.edgeProperty(dotted(path)));
  }

  private linkStyle(link: Pick<D2Edge, 'dashed'>, path: readonly D2Name[], s: D2Statement): void {
    if (dotted(path).toLowerCase() === 'stroke-dash') link.dashed = Number(s.value) > 0;
    else this.losses.add(convertTexts().d2.styles);
  }

  private shapeField(shape: D2Shape, path: readonly D2Name[], s: D2Statement): void {
    const texts = convertTexts().d2;
    const key = fieldOf(path);
    switch (key) {
      case 'label':
        this.setLabel(shape, s);
        break;
      case 'shape': {
        const form = this.textOf(s)?.toLowerCase();
        if (form === 'sequence_diagram') this.losses.add(texts.nestedSequence(shape.path));
        else shape.shape = form;
        break;
      }
      case 'icon':
        shape.iconUrl = this.textOf(s);
        break;
      case 'near':
        shape.near = this.textOf(s);
        break;
      case 'constraint':
        shape.constraints.push(...listOf(s.value).flatMap((words) => words.split(/\s+/)));
        break;
      case 'class':
        for (const name of listOf(s.value)) this.applyClass(shape, name);
        break;
      case 'style':
        this.losses.add(texts.styles);
        break;
      case 'direction':
        this.losses.add(texts.containerDirection);
        break;
      default:
        this.losses.add(texts.property(key ?? path[0]?.text ?? ''));
    }
  }

  /** A class may name other classes, and by mistake also itself. */
  private applyClass(shape: D2Shape, name: string): void {
    const key = name.toLowerCase();
    const fields = this.classes.get(key);
    if (!fields) this.losses.add(convertTexts().d2.unknownClass(name));
    else if (!this.applying.has(key)) {
      this.steps.spend(1 + fields.length);
      this.applying.add(key);
      for (const field of fields) this.shapeField(shape, field.paths[0] ?? [], field);
      this.applying.delete(key);
    }
  }

  /** Definitions of one class add up: `svc: {shape: queue}`, `svc.shape: queue`. */
  private defineClass(path: readonly D2Name[], s: D2Statement): void {
    const [name, ...field] = path;
    if (!name) return;
    const key = name.text.toLowerCase();
    const fields = this.classes.get(key) ?? [];
    this.classes.set(key, fields);
    if (field.length > 0) fields.push({ ...s, paths: [field] });
    else for (const f of s.block ?? []) fields.push(f);
  }

  private drawingField(path: readonly D2Name[], s: D2Statement): void {
    const texts = convertTexts().d2;
    const key = fieldOf(path) ?? '';
    switch (key) {
      case 'label':
        this.title = this.textOf(s);
        break;
      case 'direction':
        this.direction = this.textOf(s);
        break;
      case 'shape':
        if (this.textOf(s)?.toLowerCase() === 'sequence_diagram') this.sequence = true;
        else this.losses.add(texts.diagramProperty(key));
        break;
      case 'classes':
        if (path.length > 1) this.defineClass(path.slice(1), s);
        else if (s.block) for (const c of s.block) this.defineClass(c.paths[0] ?? [], c);
        else this.losses.add(texts.diagramProperty(key));
        break;
      case 'vars':
        if (s.value?.startsWith('@')) this.losses.add(texts.fileImports);
        // The theme and the layout of D2 itself.
        else if ([path[1], ...(s.block ?? []).map((inner) => inner.paths[0]?.[0])].some((name) => name?.text === 'd2-config')) this.losses.add(texts.diagramProperty('d2-config'));
        break;
      case 'layers':
      case 'scenarios':
      case 'steps':
        this.losses.add(texts.layers(key));
        break;
      case 'style':
        this.losses.add(texts.styles);
        break;
      default:
        this.losses.add(texts.diagramProperty(key));
    }
  }

  private setLabel(shape: D2Shape, s: D2Statement): void {
    const label = this.textOf(s);
    if (label !== undefined) shape.label = label;
  }

  /** The value in one line. */
  private textOf(s: D2Statement): string | undefined {
    if (s.value === undefined || isNull(s)) return undefined;
    if (s.blockString) {
      this.losses.add(convertTexts().d2.blockStrings);
      return firstLine(s.value);
    }
    if (s.quote !== undefined || !s.value.startsWith('@')) return oneLine(s.value);
    this.losses.add(convertTexts().d2.fileImports);
    return undefined;
  }

  /** Undefined when `_` goes above the drawing. */
  private locate(path: readonly D2Name[], from: Scope): Place | undefined {
    let scope = from;
    const names: D2Name[] = [];
    for (const name of path) {
      if (name.quoted || name.text !== '_') names.push(name);
      else if (names.length > 0) names.pop();
      else if (scope.outer) scope = scope.outer;
      else return undefined;
    }
    return { scope, names };
  }

  /** Goes to a place and creates the shapes that are missing on the way. */
  private enter({ scope, names }: Place): Scope {
    // The deepest block may still have shapes inside.
    if (scope.depth + names.length > MAX_DEPTH + 1) throw new Error(convertTexts().d2.tooDeep(MAX_DEPTH));
    let at = scope;
    for (const { text } of names) {
      const key = text.toLowerCase();
      const path = (at.outer ? `${at.path}.${text}` : text).slice(-PATH_MAX);
      let shape = at.shape.children.get(key);
      if (!shape) {
        shape = { name: text, path, parent: at.shape, children: new Map(), constraints: [], order: ++this.count };
        at.shape.children.set(key, shape);
        this.shapes.add(shape);
      }
      at = { shape, path, depth: at.depth + 1, outer: at };
    }
    return at;
  }

  /** The shape of a place, if there is one already. */
  private known({ scope, names }: Place): D2Shape | undefined {
    let shape: D2Shape | undefined = scope.shape;
    for (const { text } of names) shape = shape?.children.get(text.toLowerCase());
    return shape;
  }

  /** What `name: null` does: the shape goes, and its connections with it. */
  private erase(shape: D2Shape): void {
    const gone = new Set<D2Shape>([shape]);
    for (const each of gone) for (const child of each.children.values()) gone.add(child);
    this.remove(shape);
    for (const edge of this.edgesOf(gone)) this.edges.delete(edge);
  }

  /** Takes a shape out of the drawing, with all that is below it. */
  remove(shape: D2Shape): void {
    shape.parent?.children.delete(shape.name.toLowerCase());
    for (const child of shape.children.values()) this.remove(child);
    this.shapes.delete(shape);
  }

  /** A root `title` shape placed with `near` is the diagram title, not a shape. */
  extractTitle(): void {
    const title = this.drawing.children.get('title');
    if (title?.near !== undefined && title.children.size === 0 && this.edgesOf([title]).length === 0) {
      this.title ??= this.displayName(title);
      this.remove(title);
    }
    if ([...this.shapes].some((n) => n.near !== undefined)) this.losses.add(convertTexts().d2.near);
  }

  displayName(shape: D2Shape): string {
    return shape.label?.trim() || shape.name || keyOf(shape);
  }
}

/** The path in lower case: it stands for a shape that has no name to show, or that left the drawing. */
export function keyOf(shape: D2Shape): string {
  const names: string[] = [];
  for (let at = shape; at.parent; at = at.parent) names.push(at.name.toLowerCase());
  return names.reverse().join('\u001f');
}
