import { modelTexts } from 'oak-format/engine/i18n/model.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { joinPath, listAt, moveTo, objectAt, produce, splitPath } from 'oak-format/engine/model/path.js';
import { duplicateAfter, insertNear, removeGuarded, str } from 'oak-format/engine/model/parts/common.js';
import type { PartDescriptor, PartEdit, PartPaletteEntry, PartThumb } from 'oak-format/engine/model/parts/types.js';

/** Browser copy of WIRE_CONTROLS (specs/wireframe of oak-format); wireframe.test.ts checks that both lists match. */
export const WIRE_KINDS = [
  'row', 'column', 'card', 'section',
  'navbar', 'sidebar', 'header', 'footer', 'tabs', 'breadcrumb', 'menu', 'pagination', 'stepper',
  'title', 'text', 'link', 'badge', 'alert', 'divider', 'spacer',
  'button', 'input', 'textarea', 'select', 'search', 'checkbox', 'radio', 'toggle', 'slider', 'datepicker',
  'image', 'avatar', 'icon', 'video', 'map', 'chart',
  'list', 'table', 'progress', 'modal',
] as const;
export type WireKind = (typeof WIRE_KINDS)[number];

type Group = 'container' | 'nav' | 'text' | 'form' | 'media' | 'data';

const GROUP_THUMBS: Record<Group, PartThumb> = {
  container: 'wire-container',
  nav: 'wire-nav',
  text: 'wire-text',
  form: 'wire-input',
  media: 'wire-media',
  data: 'wire-data',
};

function groupTitle(group: Group): string {
  const { names: n, wireframe: t } = modelTexts();
  const titles: Record<Group, string> = { container: t.groups.container, nav: t.groups.nav, text: n.text, form: t.groups.forms, media: t.groups.media, data: n.data };
  return titles[group];
}

interface ControlMeta {
  label: string;
  group: Group;
  /** Layout direction of the children; only containers have one. */
  axis?: 'x' | 'y';
  thumb?: PartThumb;
  /** Fields of a new control, so it renders recognisably. */
  seed: JsonObject;
}

type Words = ReturnType<typeof modelTexts>;

/** A control whose label and seed are read in the language of the moment. */
function control(rest: Pick<ControlMeta, 'group' | 'axis' | 'thumb'>, label: (t: Words) => string, seed: (t: Words) => JsonObject): ControlMeta {
  return {
    ...rest,
    get label() {
      return label(modelTexts());
    },
    get seed() {
      return seed(modelTexts());
    },
  };
}

const controls = (...list: JsonObject[]): JsonObject[] => list;

const CONTAINER_Y = { group: 'container', axis: 'y' } as const;
const NAV = { group: 'nav' } as const;
const TEXT = { group: 'text' } as const;
const FORM = { group: 'form' } as const;
const MEDIA = { group: 'media' } as const;
const DATA = { group: 'data' } as const;

export const CONTROLS: Record<WireKind, ControlMeta> = {
  row: control({ group: 'container', axis: 'x' }, (t) => t.wireframe.labels.row, ({ content: s, wireframe: w }) => ({ children: controls({ kind: 'input', items: [s.field], width: 'fill' }, { kind: 'button', text: w.accept }) })),
  column: control(CONTAINER_Y, (t) => t.wireframe.labels.column, ({ wireframe: w }) => ({ children: controls({ kind: 'title', text: w.labels.column }, { kind: 'text' }) })),
  card: control(CONTAINER_Y, (t) => t.names.card, ({ names: n }) => ({ text: n.card })),
  section: control(CONTAINER_Y, (t) => t.content.section, ({ content: s }) => ({ text: s.section, children: [{ kind: 'text' }] })),
  modal: control(CONTAINER_Y, (t) => t.wireframe.labels.modal, ({ wireframe: w }) => ({ text: w.labels.modal, items: [w.cancel, w.accept] })),
  navbar: control(NAV, (t) => t.wireframe.labels.navbar, ({ wireframe: w }) => ({ text: w.brand, items: [w.home, w.products, w.contact] })),
  sidebar: control(NAV, (t) => t.wireframe.labels.sidebar, ({ wireframe: w }) => ({ text: w.labels.menu, items: [w.home, w.reports, w.settings] })),
  header: control(NAV, (t) => t.wireframe.labels.header, ({ wireframe: w }) => ({ text: w.labels.header, items: [w.action] })),
  footer: control(NAV, (t) => t.wireframe.labels.footer, ({ wireframe: w }) => ({ items: [w.home, w.searchItem, w.account] })),
  tabs: control(NAV, (t) => t.wireframe.labels.tabs, ({ wireframe: w }) => ({ items: [w.tab(1), w.tab(2), w.tab(3)] })),
  breadcrumb: control(NAV, (t) => t.wireframe.labels.breadcrumb, ({ content: s, wireframe: w }) => ({ items: [w.home, s.section, w.page] })),
  menu: control(NAV, (t) => t.wireframe.labels.menu, ({ wireframe: w }) => ({ text: w.actions, items: [w.edit, w.duplicate, w.remove] })),
  pagination: control(NAV, (t) => t.wireframe.labels.pagination, () => ({ items: ['‹', '1', '2', '3', '›'] })),
  stepper: control(NAV, (t) => t.wireframe.labels.stepper, ({ wireframe: w }) => ({ items: [w.cart, w.shipping, w.payment], value: 50 })),
  title: control(TEXT, (t) => t.wireframe.labels.title, ({ wireframe: w }) => ({ text: w.labels.title })),
  text: control(TEXT, (t) => t.names.text, ({ wireframe: w }) => ({ text: w.sampleText })),
  link: control(TEXT, (t) => t.wireframe.labels.link, ({ wireframe: w }) => ({ text: w.more })),
  badge: control(TEXT, (t) => t.wireframe.labels.badge, ({ wireframe: w }) => ({ text: w.isNew })),
  alert: control(TEXT, (t) => t.wireframe.labels.alert, ({ wireframe: w }) => ({ text: w.alertMessage })),
  divider: control(TEXT, (t) => t.wireframe.labels.divider, () => ({})),
  spacer: control(TEXT, (t) => t.wireframe.labels.spacer, () => ({ height: 16 })),
  button: control({ group: 'form', thumb: 'wire-button' }, (t) => t.wireframe.labels.button, ({ wireframe: w }) => ({ text: w.labels.button, variant: 'primary' })),
  input: control(FORM, (t) => t.wireframe.labels.input, ({ wireframe: w }) => ({ items: [w.inputLabel], text: w.inputHint })),
  textarea: control(FORM, (t) => t.wireframe.labels.textarea, ({ wireframe: w }) => ({ items: [w.comment] })),
  select: control(FORM, (t) => t.wireframe.labels.select, ({ wireframe: w }) => ({ items: [w.option], text: w.choose })),
  search: control(FORM, (t) => t.wireframe.labels.search, ({ wireframe: w }) => ({ text: w.searchHint })),
  checkbox: control(FORM, (t) => t.wireframe.labels.checkbox, ({ wireframe: w }) => ({ text: w.terms, checked: true })),
  radio: control(FORM, (t) => t.wireframe.labels.radio, ({ wireframe: w }) => ({ items: [w.optionA, w.optionB], checked: true })),
  toggle: control(FORM, (t) => t.wireframe.labels.toggle, ({ wireframe: w }) => ({ text: w.notifications, checked: true })),
  slider: control(FORM, (t) => t.wireframe.labels.slider, ({ wireframe: w }) => ({ text: w.volume, value: 50 })),
  datepicker: control(FORM, (t) => t.wireframe.labels.datepicker, ({ wireframe: w }) => ({ items: [w.labels.datepicker] })),
  image: control(MEDIA, (t) => t.wireframe.labels.image, ({ wireframe: w }) => ({ text: w.labels.image })),
  avatar: control(MEDIA, (t) => t.wireframe.labels.avatar, ({ wireframe: w }) => ({ text: w.fullName, items: [w.role] })),
  icon: control(MEDIA, (t) => t.names.icon, ({ wireframe: w }) => ({ icon: 'user', text: w.user })),
  video: control(MEDIA, (t) => t.wireframe.labels.video, () => ({})),
  map: control(MEDIA, (t) => t.wireframe.labels.map, () => ({})),
  chart: control(DATA, (t) => t.wireframe.labels.chart, ({ wireframe: w }) => ({ text: w.sales, items: ['30', '45', '38', '60', '52'] })),
  list: control(DATA, (t) => t.names.list, ({ content: s }) => ({ items: [s.element1, s.element2, s.element3] })),
  table: control(DATA, (t) => t.names.table, ({ content: s, wireframe: w }) => ({ items: [`${s.column1}|${s.column2}`, `${w.datum}|${w.datum}`, `${w.datum}|${w.datum}`] })),
  progress: control(DATA, (t) => t.wireframe.labels.progress, ({ wireframe: w }) => ({ text: w.labels.progress, value: 60 })),
};

export const isWireKind = (v: unknown): v is WireKind => typeof v === 'string' && Object.hasOwn(CONTROLS, v);

const SCREEN_KEY = 'screen';
const SCREEN_PATH = /^screens\.\d+$/;
const CONTROL_PATH = /^screens\.\d+\.elements\.\d+(\.children\.\d+)*$/;

const GROUP_ORDER: readonly Group[] = ['container', 'nav', 'text', 'form', 'media', 'data'];

const palette = (): readonly PartPaletteEntry[] => [
  ...GROUP_ORDER.flatMap((g) =>
    WIRE_KINDS.filter((k) => CONTROLS[k].group === g).map((k) => ({ key: k, label: CONTROLS[k].label, thumb: CONTROLS[k].thumb ?? GROUP_THUMBS[g], group: groupTitle(g) })),
  ),
  { key: SCREEN_KEY, label: modelTexts().names.screen, thumb: 'wire-screen', group: modelTexts().wireframe.groups.screens },
];

export const isScreen = (doc: JsonObject, path: string): boolean => SCREEN_PATH.test(path) && objectAt(doc, path) !== undefined;
export const isControlPath = (path: string): boolean => CONTROL_PATH.test(path);
export const isControl = (doc: JsonObject, path: string): boolean => isControlPath(path) && objectAt(doc, path) !== undefined;

const kindAt = (doc: JsonObject, path: string): WireKind | undefined => {
  const k = objectAt(doc, path)?.kind;
  return isWireKind(k) ? k : undefined;
};

/** Children axis of a drop target: screens stack vertically, containers per their kind, other controls take no children. */
export function axisOf(doc: JsonObject, path: string): 'x' | 'y' | undefined {
  if (isScreen(doc, path)) return 'y';
  const kind = isControl(doc, path) ? kindAt(doc, path) : undefined;
  return kind && CONTROLS[kind].axis;
}

/** The array that holds the children of a screen or container control. */
export const childList = (path: string): string => joinPath(path, SCREEN_PATH.test(path) ? 'elements' : 'children');

const screenOf = (path: string): string | undefined => /^screens\.\d+/.exec(path)?.[0];

const newControl = (kind: WireKind): JsonObject => ({ kind, ...structuredClone(CONTROLS[kind].seed) });

function addControl(doc: JsonObject, kind: WireKind, selected: readonly string[]): PartEdit | undefined {
  const at = selected.find((p) => isControl(doc, p) || isScreen(doc, p));
  const value = newControl(kind);
  if (at !== undefined && axisOf(doc, at)) return insertNear(doc, childList(at), undefined, value);
  if (at !== undefined) {
    const list = splitPath(at)?.list;
    return list === undefined ? undefined : insertNear(doc, list, at, value);
  }
  const last = (listAt(doc, 'screens')?.length ?? 0) - 1;
  return last < 0 ? undefined : insertNear(doc, `screens.${last}.elements`, undefined, value);
}

function addScreen(doc: JsonObject, selected: readonly string[]): PartEdit | undefined {
  const after = selected.map(screenOf).find((p) => p !== undefined && isScreen(doc, p));
  const n = listAt(doc, 'screens')?.length ?? 0;
  const title = modelTexts().wireframe.screen(n + 1);
  return insertNear(doc, 'screens', after, { title, elements: [{ kind: 'title', text: title }] });
}

/**
 * Moves a control (with its children) into the children of a screen or container control, before the element now at
 * `index`; refused for non-containers, its own descendants and drops that leave it in place.
 */
export function moveControl(doc: JsonObject, from: string, target: string, index: number): PartEdit | undefined {
  if (!isControl(doc, from) || !axisOf(doc, target) || target === from || target.startsWith(`${from}.`)) return undefined;
  const list = childList(target);
  const ready = listAt(doc, list)
    ? doc
    : produce(doc, (d) => {
        const t = objectAt(d, target);
        if (t) t.children = [];
      });
  const r = moveTo(ready, from, list, index);
  return r && { doc: r.doc, paths: [r.path] };
}

const selectable = (doc: JsonObject, paths: readonly string[]): string[] => paths.filter((p) => isControl(doc, p) || isScreen(doc, p));

export const wireframe: PartDescriptor = {
  kind: 'wireframe',
  role: (doc, path) => (path === '' ? 'root' : isScreen(doc, path) ? 'screen' : isControl(doc, path) ? 'control' : undefined),
  name: (doc, path) => {
    const o = objectAt(doc, path);
    if (path === '') return str(doc.title) || modelTexts().wireframe.wireframe;
    if (isScreen(doc, path)) return str(o?.title) || modelTexts().wireframe.screen(Number(path.split('.')[1]) + 1);
    const kind = kindAt(doc, path);
    const label = kind ? CONTROLS[kind].label : modelTexts().wireframe.control;
    const text = str(o?.text);
    return text ? `${label} · ${text}` : label;
  },
  get palette() {
    return palette();
  },
  add: (doc, key, selected) => (key === SCREEN_KEY ? addScreen(doc, selected) : isWireKind(key) ? addControl(doc, key, selected) : undefined),
  remove: (doc, paths) => removeGuarded(doc, selectable(doc, paths), ['screens']),
  duplicate: (doc, paths) => duplicateAfter(doc, selectable(doc, paths)),
  rename: (doc) => doc,
  refs: () => [],
};
