import { DIAGRAM_TYPES } from 'oak-format/engine/dsl/vocab.js';
import { COMMANDS_NOTE, FOUR_NOTE } from './guide-note.js';
import { POSITIONED } from '../commands/types.js';
import type { ChapterId } from '../i18n/guide-chapters.js';
import type { DocFormat } from '../sync/json-yjs.js';

interface Chapter {
  /** Short and stable, in English: `flow`, `styles`, `motion`, `data-tables`… */
  id: ChapterId;
  teaches: string;
  text: string;
}

/** The reference of a format in parts, so a model reads only what a request needs. */
export interface GuideBook {
  format: DocFormat;
  /** What every request needs: the lines of the format, its attributes and its connections. */
  core: string;
  chapters: readonly Chapter[];
  /** One line for each chapter: its id and what it teaches. */
  index: string;
}

/** What a diagram uses, to choose its chapters without asking. */
export interface GuideNeeds {
  type?: string;
  usesStyles?: boolean;
  usesMotion?: boolean;
  usesData?: boolean;
  /** Something of format 4. */
  usesFour?: boolean;
  usesPages?: boolean;
}

const CORE = 'core';
const COMMANDS_CHAPTER = 'commands';
const FOUR_CHAPTER = 'reuse';

/** The chapters in the order of the index, and what each one teaches. */
const CHAPTERS = [
  ['flow', 'flowcharts and activity: nodes, decisions and lanes'],
  ['architecture', 'context, deployment and C4: boxes, zones and technologies'],
  ['gantt', 'plans over time: tasks, sections, milestones and critical path'],
  ['sequence', 'messages between participants, notes and alt or loop blocks'],
  ['er', 'tables, columns, keys, crow\'s foot and SQL'],
  ['class', 'UML classes, members, relations and namespaces'],
  ['state', 'state machines, pseudostates and composite states'],
  ['mindmap', 'ideas in branches from a center'],
  ['gitgraph', 'commits, branches and merges'],
  ['chart', 'bars, lines, pie and the other charts, with or without data'],
  ['sankey', 'flow of quantities between nodes'],
  ['topic', 'event topics, partitions and consumer groups'],
  ['wireframe', 'sketches of screens and their controls'],
  ['kinds', 'the other `kind` of the boxes (BPMN, C4, UML, DFD, Chen) and the arrowheads of the connections'],
  ['styles', 'colors, transparency, named styles, text, shadow, rotation and stacking'],
  ['dress', 'change any type completely: page background, zones, silhouette, glow, corners and labels (format 5)'],
  ['shapes', 'free shapes, free arrows, tables, lists and comments'],
  ['motion', 'playback by steps, own animations, packets and own icons'],
  ['actions', 'what happens in each step: send, play, set, show and hide'],
  ['data', 'datasets, bodies, scenarios, traces, gauges and heat map (format 3)'],
  ['data-tables', 'dataset, queries, live table, gauges and heat map (format 3)'],
  ['data-messages', 'bodies, packet fields, endpoints, latencies and trace (format 3)'],
  ['data-actions', 'the actions of format 3 and what happens when a piece is tapped'],
  ['data-cases', 'scenarios with their expected result (format 3)'],
  [FOUR_CHAPTER, 'chains, constants, templates, effects, transitions and packages (format 4); elements with their own texts, icon and ports (format 6)'],
  ['pages', 'several diagrams in one document'],
  ['formats', 'import and convert Mermaid, D2, Structurizr and SQL'],
  ['tech', 'the keys of `tech` and the names of `icon`'],
  ['code-map', 'draw a repository and compare it with the drawing'],
  ['canonical', 'how the text is written when it is saved'],
  [COMMANDS_CHAPTER, 'change a diagram with commands instead of writing it'],
  ['workflow', 'the recommended steps for an agent'],
] as const;

type PartId = ChapterId | typeof CORE;

/** The headings of each part, chosen by hand: a new one must be put here. */
const HEADINGS: Readonly<Record<DocFormat, Partial<Record<PartId, readonly string[]>>>> = {
  oak: {
    core: ['The `.oak` language — reference', '1. Lexical rules', '2. Header and directives', '3. Attributes `[…]`', '4. Positions', '5. Connections', '6. Types'],
    kinds: ['Other figures and arrowheads'],
    flow: ['flow — UML activity'],
    architecture: ['architecture — context, deployment, C4'],
    gantt: ['gantt'],
    sequence: ['sequence'],
    er: ['er — entity–relationship'],
    class: ['class — UML classes'],
    state: ['state — state machine'],
    mindmap: ['mindmap — mind map'],
    gitgraph: ['gitgraph'],
    chart: ['chart', 'The new charts and data in a chart'],
    sankey: ['sankey — flow of quantities (format 3)', '`sankey`: flow of quantities'],
    topic: ['topic — topics, partitions and groups (format 3)', '`topic`: topics, partitions and groups'],
    wireframe: ['wireframe'],
    styles: [
      '6b. Styles and colors (`format`, `color`, `style`, `class`)',
      'The key: `format 2` and `format 3`',
      'Define',
      'Use: `class`',
      'Which one wins',
      'What each element takes',
      'Which value each property takes',
      'Transparency',
      'Names that do not exist',
      'A new file in an older program',
    ],
    dress: ['Everything can be changed (`format 5`)'],
    shapes: ['7. Free shapes and comments (all types)'],
    motion: [
      '7b. Animation (all types)',
      '7c. Animations, packets and actions (`motion`, `packet`, `icon`, `send`, `play`, `set`, `show`, `hide`)',
      '`motion`: a custom animation',
      '`packet`: what travels along a connection',
      '`icon`: a custom icon',
      'Limits',
    ],
    actions: ['The actions of a step', 'Which one wins when two things change the same thing', 'Actions with each preset', 'Which files show it', 'What does not exist', 'To make it understandable'],
    'data-tables': [
      '7d. Data, bodies and views (format 3)',
      '`dataset`: a data table',
      'Live table',
      'Gauges',
      'The data query (`data`)',
      'Heat map (`heat`)',
      'Limits of `format 3`',
      'The still image',
      'Privacy',
    ],
    'data-messages': ['`body`: the text of a message', 'Packet fields', 'Endpoints and latency', 'Latencies and `trace`'],
    'data-actions': ['The new actions', '`on tap`: tap a piece'],
    'data-cases': ['`scenario`: cases with their expected result'],
    [FOUR_CHAPTER]: ['7e. Reuse and share (format 4)', 'Light and blur', 'Style packages (`package`)', 'Elements: boxes with parts and ports (`format 6`)'],
    pages: ['8. Pages'],
    canonical: ['9. Canonical form and round-trip laws'],
  },
  json: {
    core: ['open-arch-kit — spec guide', 'Style rules (non-negotiable)', 'Fields common to every diagram', 'Connections (`edges`)'],
    flow: ['1. Flow (`type: "flow"`) — UML activity'],
    architecture: ['2. Architecture (`type: "architecture"`) — context / deployment / C4'],
    gantt: ['3. Gantt (`type: "gantt"`) — cascading plan'],
    sequence: ['4. Sequence (`type: "sequence"`) — UML'],
    er: ['5. Entity–relationship (`type: "er"`)', 'Export ER to SQL and read a database'],
    class: ['6. Classes (`type: "class"`) — UML'],
    state: ['7. States (`type: "state"`) — UML state machine'],
    mindmap: ['8. Mind map (`type: "mindmap"`)'],
    gitgraph: ['9. Git (`type: "gitgraph"`)'],
    chart: ['10. Chart (`type: "chart"`)'],
    sankey: ['10b. Sankey (`type: "sankey"`) — flow of quantities'],
    topic: ['10c. Topic (`type: "topic"`) — partitions and groups'],
    wireframe: ['11. Wireframe (`type: "wireframe"`)'],
    styles: [
      'Free colors for nodes (`fill`, `stroke`)',
      'Border, gradient and opacity of nodes',
      'Named styles and colors (`format`, `colors`, `styles`, `class`)',
      'Stacking order (`z`)',
      'Text style (`textColor`, `font`, `fontSize`, `align`, `valign`)',
      'Shadow and rotation (`shadow`, `rotate`)',
    ],
    dress: ['Everything can be changed (`format 5`)'],
    shapes: ['Free shapes (`shapes`)', 'Comments (`comments`)'],
    motion: ['Connection movement (`motion`, `speed`, `travel`)', 'Animation (`animate`, `motions`, `packets`, `icons`)'],
    data: ['Data, bodies and views (format 3)'],
    [FOUR_CHAPTER]: ['Reuse and share (format 4)', 'Elements (format 6)'],
    pages: ['Pages (`type: "pages"`)'],
    formats: ['Text, Mermaid, D2 and Structurizr', 'Styles in Mermaid'],
    tech: ['Technologies (`tech`) and icons'],
    'code-map': ['Code map and drift', 'Check the drawing (`lint`)'],
    commands: ['Editing with MCP tools (editor commands)'],
    workflow: ['Recommended workflow (agents)'],
  },
};

/** Small headings that several parts have: they stay with the part that they are in. */
const WITH_THE_PART_BEFORE: readonly string[] = ['In JSON', 'With the agent and the editor'];

interface Section {
  heading: string;
  text: string;
}

/** The text cut before each heading; a `#` inside a block of code is not one. */
export function guideSections(source: string): Section[] {
  const sections: Section[] = [];
  let inCode = false;
  for (const line of source.split(/(?<=\n)/)) {
    if (line.startsWith('```')) inCode = !inCode;
    const heading = inCode ? undefined : /^#{1,4} (.*)/.exec(line)?.[1]?.trimEnd();
    const last = sections.at(-1);
    if (heading !== undefined || !last) sections.push({ heading: heading ?? '', text: line });
    else last.text += line;
  }
  return sections;
}

function chapterIdOf(format: DocFormat, heading: string): PartId | undefined {
  const entries = Object.entries(HEADINGS[format]) as [PartId, readonly string[]][];
  return entries.find(([, headings]) => headings.includes(heading))?.[0];
}

/** The headings that nobody put in a chapter yet. */
export const unlistedHeadings = (format: DocFormat, source: string): string[] =>
  guideSections(source).flatMap(({ heading }) => (chapterIdOf(format, heading) || WITH_THE_PART_BEFORE.includes(heading) ? [] : [heading]));

/** Cuts the text of docs/DSL.md or docs/GUIDE.md. Nothing of it is lost: it is all in `core` or in one chapter. */
export function guideBook(format: DocFormat, source: string): GuideBook {
  const parts = new Map<PartId, string>();
  const add = (id: PartId, text: string): void => void parts.set(id, (parts.get(id) ?? '') + text);
  let current: PartId = CORE;
  for (const { heading, text } of guideSections(source)) {
    current = chapterIdOf(format, heading) ?? current;
    add(current, text);
  }
  add(FOUR_CHAPTER, FOUR_NOTE);
  add(COMMANDS_CHAPTER, COMMANDS_NOTE);
  const listed = CHAPTERS.flatMap(([id, teaches]) => {
    const text = parts.get(id);
    return text === undefined ? [] : [{ id, teaches, text }];
  });
  return {
    format,
    core: parts.get(CORE) ?? '',
    chapters: listed,
    index: listed.map(({ id, teaches }) => `- ${id}: ${teaches}`).join('\n'),
  };
}

export function chapterOf(book: GuideBook, id: string): Chapter | undefined {
  return book.chapters.find((chapter) => chapter.id === id);
}

/** What a common change does not need of a chapter: it goes only to who asks for the chapter by its id. */
const ASIDE: readonly string[] = ['In JSON', 'With the agent and the editor', '`icon`: a custom icon', 'Limits', 'Which files show it', 'What does not exist', 'A new file in an older program'];

/** A chapter in what nearly every change needs, and the rest of it; each one with its headings. */
export function chapterParts({ text }: Chapter): { main: string; rest: string } {
  const sections = guideSections(text);
  const joined = (isAside: boolean): string => sections.flatMap((section) => (ASIDE.includes(section.heading) === isAside ? [section.text] : [])).join('');
  return { main: joined(false), rest: joined(true) };
}

export const isTypeChapter = (id: string): boolean => DIAGRAM_TYPES.some((type) => type === id);

function neededIds(book: GuideBook, { type, usesStyles, usesMotion, usesData, usesFour, usesPages }: GuideNeeds): string[] {
  return [
    ...(type && isTypeChapter(type) ? [type, ...(POSITIONED.some((one) => one === type) ? ['kinds'] : [])] : []),
    ...(usesStyles ? ['styles', 'dress'] : []),
    ...(usesMotion ? ['motion', 'actions'] : []),
    ...(usesData ? book.chapters.map(({ id }) => id).filter((id) => id === 'data' || id.startsWith('data-')) : []),
    ...(usesFour ? [FOUR_CHAPTER] : []),
    ...(usesPages ? ['pages'] : []),
  ];
}

function typeChoice(book: GuideBook): string {
  const lines = book.index.split('\n').filter((line) => isTypeChapter(line.slice(2, line.indexOf(':'))));
  return `\n## Types of diagram\nChoose the one that best tells what was asked:\n${lines.join('\n')}\n`;
}

/** The core and the chapters that a diagram needs, for a model without tools. */
export function guideFor(book: GuideBook, needs: GuideNeeds): string {
  const chosen = neededIds(book, needs).flatMap((id) => chapterOf(book, id)?.text ?? []);
  const choice = needs.type && isTypeChapter(needs.type) ? [] : [typeChoice(book)];
  return [book.core, ...choice, ...chosen].join('');
}
