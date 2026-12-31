import { useMemo } from 'react';
import { DIAGRAM_TYPES, type DiagramType } from '../../api/schemas';
import { oakAvailable, oakText } from '../../spec/codec';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { serialize } from 'oak-format/engine/model/ops.js';
import { useUi } from '../../store/ui';
import { SEARCH_KEYS } from '../../hooks/useShortcuts';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Kbd } from '../ui/Kbd';
import { Glyph } from '../ui/Glyph';
import { ActionsProvider, pick, useActions } from './actions/catalog';
import type { ActionId, Actions } from './actions/types';
import { useHelpKey } from './help-key';
import { KIND_LABEL } from './kinds';
import { ownLang } from 'oak-format/engine/i18n/own-lang.js';
import { islesTexts } from '../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const TEXTS = shellTexts().cheatSheet;
const WORDS = shellTexts().samples;
const KEYS = shellTexts().shortcuts;
const LANG = ownLang();

/** One minimal spec per type; shown as canonical .oak (written by toOak) so the examples always match the real grammar. */
const SAMPLES: Record<DiagramType, JsonObject> = {
  flow: { type: 'flow', ...LANG, nodes: [{ id: WORDS.start, kind: 'start' }, { id: WORDS.step, label: WORDS.validate }, { id: WORDS.end, kind: 'end' }], edges: [{ from: WORDS.start, to: WORDS.step }, { from: WORDS.step, to: WORDS.end }] },
  architecture: {
    type: 'architecture',
    ...LANG,
    nodes: [{ id: 'web', title: 'Web' }],
    zones: [{ id: 'gcp', title: 'GCP', kind: 'gcp', nodes: [{ id: 'api', title: 'API' }] }],
    edges: [{ from: 'web', to: 'api', label: 'HTTPS' }],
  },
  gantt: {
    type: 'gantt',
    ...LANG,
    workdays: true,
    holidays: ['2026-01-12'],
    critical: true,
    markers: [{ date: '2026-01-23', label: WORDS.delivery }],
    sections: [
      {
        title: WORDS.phase,
        color: 'blue',
        tasks: [
          { id: 'a', name: WORDS.analysis, start: '2026-01-05', duration: '1w', label: 'Ana' },
          { id: 'b', name: WORDS.design, after: 'a', duration: '5d' },
        ],
      },
    ],
  },
  sequence: {
    type: 'sequence',
    ...LANG,
    participants: [{ id: WORDS.customer, kind: 'actor' }, { id: 'api' }],
    steps: [{ from: WORDS.customer, to: 'api', label: `GET /${WORDS.orders}` }, { from: 'api', to: WORDS.customer, label: '200', kind: 'reply' }],
  },
  er: {
    type: 'er',
    ...LANG,
    entities: [{ id: WORDS.customer, columns: [{ name: 'id', type: 'uuid', key: 'pk' }] }, { id: WORDS.order, columns: [{ name: WORDS.customerId, type: 'uuid', key: 'fk' }] }],
    relations: [{ from: WORDS.customer, to: WORDS.order, label: WORDS.places, fromCard: 'one', toCard: 'zero-many' }],
  },
  class: {
    type: 'class',
    ...LANG,
    classes: [{ id: 'Repo', stereotype: 'interface', methods: [`+${WORDS.save}(): void`] }, { id: WORDS.orderRepo, attributes: ['-db: Pool'] }],
    relations: [{ from: WORDS.orderRepo, to: 'Repo', kind: 'implementation' }],
  },
  state: {
    type: 'state',
    ...LANG,
    states: [{ id: WORDS.initial, kind: 'start' }, { id: WORDS.pending, entry: WORDS.notify }, { id: WORDS.end, kind: 'end' }],
    transitions: [{ from: WORDS.initial, to: WORDS.pending }, { from: WORDS.pending, to: WORDS.end, label: WORDS.paid }],
  },
  mindmap: { type: 'mindmap', ...LANG, root: { label: WORDS.project, children: [{ label: WORDS.goals }, { label: WORDS.risks }] } },
  gitgraph: { type: 'gitgraph', ...LANG, actions: [{ do: 'commit' }, { do: 'branch', name: 'develop' }, { do: 'commit' }, { do: 'checkout', name: 'main' }, { do: 'merge', name: 'develop' }] },
  chart: { type: 'chart', ...LANG, kind: 'bar', categories: [WORDS.january, WORDS.february], series: [{ name: WORDS.sales, values: [10, 14] }] },
  wireframe: { type: 'wireframe', ...LANG, screens: [{ title: 'Login', elements: [{ kind: 'input', text: WORDS.email }, { kind: 'button', text: WORDS.signIn }] }] },
  sankey: { type: 'sankey', ...LANG, format: 3, links: [{ from: WORDS.start, to: WORDS.step, value: 100 }, { from: WORDS.step, to: WORDS.end, value: 80 }] },
  topic: { type: 'topic', ...LANG, format: 3, id: WORDS.orders, partitions: 2, events: [{ key: 'ana', label: WORDS.orderTitle }, { key: 'leo', label: WORDS.paid }], groups: [{ id: WORDS.sales, paceMs: 400 }] },
};

/** Canvas gestures worth knowing per type, listed under its example. */
const TIPS: Partial<Record<DiagramType, readonly string[]>> = {
  gantt: TEXTS.ganttTips,
};

/** The table of the examples that read data. */
const ORDERS: JsonObject = {
  title: WORDS.orders,
  columns: [
    { name: 'id', type: 'number' },
    { name: WORDS.product, type: 'text' },
    { name: 'total', type: 'number' },
    { name: WORDS.status, type: 'text' },
  ],
  rows: [
    [1001, WORDS.shoes, 45990, WORDS.done],
    [1002, WORDS.shirt, 12990, WORDS.pending],
  ],
};

/** Features shared by every type: styles, free shapes and comments, and documents made of several pages. */
const EXTRAS: readonly (readonly [string, JsonObject, (readonly string[])?])[] = [
  [
    TEXTS.styles,
    {
      type: 'flow',
      ...LANG,
      format: 2,
      colors: { [WORDS.brand]: '#c33c00' },
      styles: { node: { order: 1, shadow: 'soft' }, [`.${WORDS.critical}`]: { order: 2, fill: '#fde8e8', stroke: WORDS.brand, weight: 2.5 } },
      nodes: [{ id: WORDS.order, label: WORDS.orderTitle }, { id: WORDS.step, label: WORDS.validate, class: WORDS.critical }],
      edges: [{ from: WORDS.order, to: WORDS.step, color: WORDS.brand }],
    },
    TEXTS.stylesTips,
  ],
  [
    TEXTS.freeShapes,
    {
      type: 'flow',
      ...LANG,
      nodes: [{ id: WORDS.order, label: WORDS.orderTitle }],
      edges: [],
      shapes: [
        { id: WORDS.notice, kind: 'rect', x: 0, y: 120, width: 160, height: 56, text: WORDS.reviewNote, color: 'amber', fill: true },
        { id: WORDS.arrow, kind: 'arrow', x: 80, y: 120, x2: 80, y2: 64 },
      ],
      comments: [{ id: 'c1', x: 0, y: 0, on: WORDS.order, by: 'Ana', at: '2026-12-14T10:00:00Z', text: WORDS.stockQuestion }],
    },
  ],
  [TEXTS.pagesDocument, { type: 'pages', title: WORDS.platform, pages: [{ id: WORDS.context, name: WORDS.contextName, diagram: SAMPLES.architecture }, { id: WORDS.flow, name: WORDS.flowName, diagram: { file: `${WORDS.flow}.oak` } }] }],
  [
    TEXTS.data,
    {
      type: 'architecture',
      ...LANG,
      format: 3,
      datasets: {
        [WORDS.orders]: ORDERS,
      },
      packets: { [WORDS.order]: { label: WORDS.orderTitle } },
      nodes: [
        { id: WORDS.customer, title: WORDS.customer },
        { id: 'api', title: 'API', meter: 'cpu', meterAs: 'bar', value: 40, warn: 70, crit: 85, max: 100, unit: '%' },
        { id: WORDS.db, title: WORDS.database, table: WORDS.orders, show: ['id', WORDS.product, 'total', WORDS.status], rows: 5 },
      ],
      edges: [
        { from: WORDS.customer, to: 'api' },
        { from: 'api', to: WORDS.db },
      ],
      shapes: [{ id: WORDS.salesId, kind: 'text', text: '0', x: 0, y: 220, color: 'teal', fill: true, fontSize: 15 }],
      animate: {
        preset: 'scene',
        steps: [
          {
            label: WORDS.validate,
            actions: [
              { do: 'insert', data: WORDS.orders, row: [1003, WORDS.backpack, 29990, WORDS.done] },
              { do: 'update', data: WORDS.orders, key: 1002, cells: { [WORDS.status]: WORDS.done } },
              { do: 'delete', data: WORDS.orders, key: 1001 },
              { do: 'select', data: WORDS.orders, where: { [WORDS.status]: WORDS.done } },
              { do: 'count', on: WORDS.salesId, from: 0, to: 2, after: ` ${WORDS.orders}`, with: 'up' },
              { do: 'write', on: WORDS.salesId, text: WORDS.paid, with: 'fade' },
              { do: 'camera', to: WORDS.db, zoom: 1.6, cut: true },
              { do: 'set', on: 'api', look: {}, metrics: { cpu: 80 }, overMs: 3000 },
            ],
          },
        ],
      },
    },
    TEXTS.dataTips,
  ],
  [
    TEXTS.bodies,
    {
      type: 'architecture',
      ...LANG,
      format: 3,
      bodies: {
        [WORDS.purchase]: { format: 'json', type: 'application/json', title: `POST /${WORDS.orders}`, text: '{ "id": 1 }' },
      },
      packets: {
        [WORDS.purchase]: {
          label: `POST /${WORDS.orders}`,
          open: 'arrive',
          headers: true,
          body: WORDS.purchase,
          fields: [
            { name: 'id', value: 1 },
            { name: 'token', value: 'tok_9f2', private: true },
          ],
        },
      },
      nodes: [
        { id: WORDS.customer, title: WORDS.customer },
        { id: 'api', title: 'API', endpoints: [{ id: WORDS.create, method: 'POST', path: `/${WORDS.orders}`, status: 201, body: WORDS.purchase, note: WORDS.validate }] },
      ],
      edges: [{ from: WORDS.customer, to: 'api', label: `POST /${WORDS.orders}`, body: WORDS.purchase, latencyMs: 20 }],
      animate: {
        preset: 'scene',
        steps: [
          {
            label: WORDS.step,
            actions: [{ do: 'data', packet: WORDS.purchase, title: `POST /${WORDS.charges}`, fields: { id: 1042, token: null } }],
          },
        ],
      },
    },
    TEXTS.bodiesTips,
  ],
  [
    TEXTS.casesTaps,
    {
      type: 'architecture',
      ...LANG,
      format: 3,
      packets: { post: { label: `POST /${WORDS.orders}` }, r503: { label: '503' } },
      nodes: [
        { id: WORDS.customer, title: WORDS.customer },
        { id: 'api', title: 'API' },
        { id: WORDS.db, title: WORDS.database },
      ],
      edges: [
        { from: WORDS.customer, to: 'api' },
        { from: 'api', to: WORDS.db },
      ],
      scenarios: [
        {
          id: WORDS.outage,
          title: WORDS.outageTitle,
          expect: 503,
          data: { [WORDS.card]: WORDS.good, stock: 3, total: 46 },
          seen: { stock: { on: WORDS.db }, total: { travels: true } },
          steps: [
            { label: WORDS.step, actions: [{ do: 'send', packet: 'post', path: [WORDS.customer, 'api'], then: [{ do: 'value', data: 'stock', to: 2 }] }] },
            { label: WORDS.end, actions: [{ do: 'send', packet: 'r503', path: ['api', WORDS.customer] }] },
          ],
        },
      ],
      taps: [
        {
          on: 'api',
          hint: 'ring',
          actions: [
            { do: 'camera', to: 'api', zoom: 1.6 },
            { do: 'send', packet: 'post', path: ['api', WORDS.db] },
          ],
        },
      ],
    },
    TEXTS.casesTapsTips,
  ],
  [
    TEXTS.traceHeat,
    {
      type: 'architecture',
      ...LANG,
      format: 3,
      datasets: {
        [WORDS.day]: {
          title: WORDS.dayTitle,
          columns: [
            { name: WORDS.service, type: 'text' },
            { name: WORDS.hour, type: 'number' },
            { name: 'latency', type: 'number' },
          ],
          rows: [
            ['api', 14, 665],
            [WORDS.db, 14, 612],
          ],
        },
      },
      nodes: [
        { id: WORDS.customer, title: WORDS.customer },
        { id: 'api', title: 'API' },
        { id: WORDS.db, title: WORDS.database },
      ],
      edges: [
        { from: WORDS.customer, to: 'api', latencyMs: 40 },
        { from: 'api', to: WORDS.db, latencyMs: 120 },
      ],
      traces: [
        {
          title: `GET /${WORDS.start}`,
          limitMs: 250,
          calls: [{ from: WORDS.customer, to: 'api', calls: [{ from: 'api', to: WORDS.db }] }],
        },
      ],
      heat: { metric: 'latency', data: WORDS.day, on: WORDS.service, time: WORDS.hour, max: 900 },
    },
    TEXTS.traceHeatTips,
  ],
  [
    TEXTS.chartData,
    {
      type: 'chart',
      ...LANG,
      format: 3,
      title: WORDS.sales,
      kind: 'combo',
      unit: 'CLP',
      datasets: {
        [WORDS.orders]: {
          columns: [
            { name: WORDS.hour, type: 'number' },
            { name: 'total', type: 'number' },
          ],
          rows: [
            [9, 58980],
            [10, 45990],
          ],
        },
      },
      data: { from: WORDS.orders, by: WORDS.hour, sum: 'total', sort: 'name' },
    },
    TEXTS.chartDataTips,
  ],
  [
    TEXTS.chartShape,
    {
      type: 'architecture',
      ...LANG,
      format: 3,
      datasets: {
        [WORDS.orders]: ORDERS,
      },
      nodes: [
        { id: 'api', title: 'API' },
        { id: WORDS.db, title: WORDS.database },
      ],
      edges: [{ from: 'api', to: WORDS.db }],
      shapes: [
        {
          id: WORDS.salesId,
          kind: 'chart',
          chart: 'stacked',
          text: WORDS.sales,
          data: { from: WORDS.orders, by: WORDS.product, sum: 'total', split: WORDS.status },
          width: 420,
          height: 260,
          x: 0,
          y: 120,
        },
      ],
    },
    TEXTS.chartShapeTips,
  ],
];

const textOf = (doc: JsonObject): string => oakText(doc) ?? serialize(doc);
const exampleOf = (type: DiagramType): string => textOf(SAMPLES[type]);

function Example({ title, text, open, tips = [] }: { title: string; text: string; open: boolean; tips?: readonly string[] }) {
  return (
    <details open={open} className="rounded border border-line bg-white">
      <summary className="cursor-pointer px-2 py-1 text-xs font-bold text-navy select-none">{title}</summary>
      <pre className="overflow-auto border-t border-line bg-[#fefcfa] px-2 py-1.5 font-mono text-[11px] leading-[1.45] text-ink">{text}</pre>
      {tips.length > 0 && (
        <ul aria-label={TEXTS.gestures(title)} className="flex list-disc flex-col gap-0.5 border-t border-line py-1.5 pr-2 pl-5 text-[11px] leading-normal text-ink">
          {tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

/** One collapsible example per diagram type, the open file's type first and expanded. */
export function CheatSheet({ current }: { current: DiagramType | undefined }) {
  const order = useMemo(() => (current ? [current, ...DIAGRAM_TYPES.filter((t) => t !== current)] : DIAGRAM_TYPES), [current]);
  return (
    <div className="flex flex-col gap-1 pt-1">
      <p className="px-1 pb-1 text-[11px] leading-normal text-muted">
        {oakAvailable() ? TEXTS.inOak : TEXTS.inJson}
        {TEXTS.reference}
        <code className="font-mono">docs/DSL.md</code>
      </p>
      {order.map((type) => (
        <Example key={type} title={KIND_LABEL[type]} text={exampleOf(type)} open={type === current} tips={TIPS[type]} />
      ))}
      {EXTRAS.map(([title, doc, tips]) => (
        <Example key={title} title={title} text={textOf(doc)} open={false} tips={tips} />
      ))}
    </div>
  );
}

type Shortcut = readonly [keys: string, action: string];

/** The tools with a letter of their own, listed together; the comment one has its own row. */
const TOOL_IDS: readonly ActionId[] = ['select', 'rect', 'ellipse', 'diamond', 'text', 'arrow'];

/** Every keyboard shortcut and canvas gesture of the editor, grouped as the «?» sheet shows them. */
export function shortcutsOf(actions: Actions): readonly (readonly [group: string, rows: readonly Shortcut[]])[] {
  const keysOf = (...ids: ActionId[]): string => pick(actions, ids).map((action) => action.keys).join(' / ');
  const named = (id: ActionId): Shortcut => [keysOf(id), actions[id].name];
  const tools = pick(actions, TOOL_IDS);
  return [
    [
      KEYS.general,
      [
        named('keys'),
        [SEARCH_KEYS, islesTexts().search.open],
        named('save'),
        named('files'),
        [keysOf('undo', 'redo'), KEYS.undoRedo],
        named('code'),
        named('shapes'),
        ['/', KEYS.searchShapes],
        ['↑ / ↓', KEYS.stepFile],
        named('assist'),
      ],
    ],
    [
      KEYS.tools,
      [
        [tools.map((tool) => tool.keys).join(' '), tools.map((tool) => tool.name.toLocaleLowerCase()).join(' · ')],
        [keysOf('comment'), KEYS.commentTool],
        ['Esc', KEYS.escape],
      ],
    ],
    [
      KEYS.editing,
      [
        [KEYS.dragEmptyKeys, KEYS.dragEmpty],
        [KEYS.shiftKeys, KEYS.addToSelection],
        [KEYS.cornerKeys, KEYS.deform],
        ['Ctrl A', KEYS.selectAll],
        ['Ctrl C / Ctrl X / Ctrl V', KEYS.clipboard],
        [keysOf('duplicate'), KEYS.duplicate],
        [keysOf('remove'), KEYS.remove],
        [KEYS.renameKeys, KEYS.rename],
        [KEYS.propertiesKeys, KEYS.properties],
        ['Tab / Enter', KEYS.mindmap],
        [KEYS.arrowKeys, KEYS.nudge],
        ['G / Shift G', KEYS.turn],
        [KEYS.turnHandleKeys, KEYS.turnHandle],
        [KEYS.moveHandleKeys, KEYS.moveHandle],
        ['Ctrl G / Ctrl Shift G', KEYS.group],
        [KEYS.enterGroupKeys, KEYS.enterGroup],
        ['Alt Shift H / Alt Shift V', KEYS.distribute],
        ['Ctrl Shift F / Ctrl Shift B', KEYS.frontBack],
        ['Ctrl Alt Shift F / Ctrl Alt Shift B', KEYS.oneStep],
      ],
    ],
    [
      KEYS.connections,
      [
        [KEYS.blueDotKeys, KEYS.dragConnect],
        [KEYS.plusKeys, KEYS.plus],
        [KEYS.shiftPlusKeys, KEYS.shiftPlus],
        [KEYS.dragPlusKeys, KEYS.dragPlus],
        [KEYS.altArrowKeys, KEYS.altArrow],
      ],
    ],
    [
      KEYS.routing,
      [
        [KEYS.segmentKeys, KEYS.segment],
        [KEYS.midpointKeys, KEYS.midpoint],
        [KEYS.bendKeys, KEYS.bend],
        [KEYS.labelKeys, KEYS.label],
        [KEYS.tipKeys, KEYS.tip],
        [KEYS.inspectorKeys, KEYS.inspector],
      ],
    ],
    [
      KEYS.view,
      [
        [KEYS.panKeys, KEYS.pan],
        [KEYS.wheelKeys, KEYS.zoom],
        [keysOf('find'), KEYS.find],
        ['+ / −', KEYS.zoom],
        ['F · 0', KEYS.fit],
        ['1', KEYS.zoomFull],
        [KEYS.touchKeys, KEYS.touch],
      ],
    ],
  ];
}

function ShortcutList() {
  const groups = shortcutsOf(useActions());
  return (
    <div className="grid min-h-0 gap-x-6 gap-y-4 overflow-auto px-5 py-4 sm:grid-cols-2">
      {groups.map(([group, rows]) => (
        <section key={group} aria-label={group}>
          <h3 className="pb-1.5 text-[10px] font-bold tracking-[.12em] text-muted uppercase">{group}</h3>
          <dl className="grid grid-cols-[fit-content(45%)_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-1.5 text-xs text-ink">
            {rows.map(([keys, action]) => (
              <div key={keys} className="contents">
                <dt className="text-right">
                  <Kbd>{keys}</Kbd>
                </dt>
                <dd className="break-words">{action}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

/** Modal list of every shortcut, opened with «?», from the Oak menu or from the search of actions. */
export function ShortcutSheet() {
  const open = useUi((s) => s.shortcutsOpen);
  const close = (): void => useUi.getState().setShortcutsOpen(false);
  useHelpKey();
  return (
    <Dialog open={open} onClose={close} labelledBy="keysttl" className="w-[min(640px,calc(100vw-24px))] rounded-[18px]! border-0! shadow-isle!">
      <div className="flex max-h-[calc(100dvh-48px)] flex-col">
        <header className="flex items-center gap-2 border-b border-line px-5 py-3">
          <h2 id="keysttl" className="flex-1 text-[15px] font-bold text-navy">
            {shellTexts().topBar.shortcuts}
          </h2>
          <Button variant="ghost" aria-label={shellTexts().common.close} onClick={close}>
            <Glyph name="close" className="size-4" />
          </Button>
        </header>
        {open && (
          <ActionsProvider>
            <ShortcutList />
          </ActionsProvider>
        )}
      </div>
    </Dialog>
  );
}
