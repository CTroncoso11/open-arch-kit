import { DIAGRAM_TYPES } from 'oak-format/engine/dsl/vocab.js';
import { COMMANDS_NOTE, FOUR_NOTE } from './guide-note.js';
import { POSITIONED } from '../commands/types.js';
import type { DocFormat } from '../sync/json-yjs.js';

interface Chapter {
  /** Short and stable, in English: `flow`, `styles`, `motion`, `data-tables`… */
  id: string;
  title: string;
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

/** The chapters in the order of the index: its title and what it teaches. */
const CHAPTERS = [
  ['flow', 'Flujo', 'diagramas de flujo y actividad: nodos, decisiones y carriles'],
  ['architecture', 'Arquitectura', 'contexto, despliegue y C4: cajas, zonas y tecnologías'],
  ['gantt', 'Gantt', 'planes en el tiempo: tareas, secciones, hitos y ruta crítica'],
  ['sequence', 'Secuencia', 'mensajes entre participantes, notas y bloques alt o loop'],
  ['er', 'Entidad–relación', 'tablas, columnas, claves, pata de gallo y SQL'],
  ['class', 'Clases', 'clases UML, miembros, relaciones y namespaces'],
  ['state', 'Estados', 'máquinas de estados, pseudoestados y estados compuestos'],
  ['mindmap', 'Mapa mental', 'ideas en ramas desde un centro'],
  ['gitgraph', 'Git', 'commits, ramas y merges'],
  ['chart', 'Gráfico', 'barras, líneas, torta y los demás gráficos, con o sin datos'],
  ['sankey', 'Sankey', 'flujo de cantidades entre nodos'],
  ['topic', 'Topic', 'temas de eventos, particiones y grupos que consumen'],
  ['wireframe', 'Wireframe', 'bocetos de pantallas y sus controles'],
  ['kinds', 'Figuras y puntas', 'los otros `kind` de las cajas (BPMN, C4, UML, DFD, Chen) y las puntas de las conexiones'],
  ['styles', 'Estilos y colores', 'colores, transparencia, estilos con nombre, texto, sombra, giro y apilado'],
  ['dress', 'Todo el aspecto', 'cambiar por completo cualquier tipo: fondo de la página, zonas, silueta, brillo, esquinas y etiquetas (format 5)'],
  ['shapes', 'Formas y comentarios', 'formas libres, flechas libres, tablas, listas y comentarios'],
  ['motion', 'Movimiento', 'la reproducción por pasos, las animaciones propias, los paquetes y los iconos propios'],
  ['actions', 'Acciones', 'lo que pasa en cada paso: send, play, set, show y hide'],
  ['data', 'Datos', 'tablas de datos, cuerpos, escenarios, trazas, medidores y mapa de calor (format 3)'],
  ['data-tables', 'Tablas de datos', 'dataset, consultas, tabla viva, medidores y mapa de calor (format 3)'],
  ['data-messages', 'Mensajes', 'cuerpos, campos de paquetes, endpoints, latencias y trace (format 3)'],
  ['data-actions', 'Acciones con datos', 'las acciones de format 3 y lo que pasa al tocar una pieza'],
  ['data-cases', 'Casos', 'escenarios con su resultado esperado (format 3)'],
  [FOUR_CHAPTER, 'Escribir una vez', 'cadenas, constantes, plantillas, efectos, transiciones y paquetes (format 4); elementos con textos, icono y puertos propios (format 6)'],
  ['pages', 'Páginas', 'varios diagramas en un documento'],
  ['formats', 'Otros formatos', 'importar y convertir Mermaid, D2, Structurizr y SQL'],
  ['tech', 'Tecnologías e íconos', 'las claves de `tech` y los nombres de `icon`'],
  ['code-map', 'Mapa del código', 'dibujar un repositorio y compararlo con el dibujo'],
  ['canonical', 'Forma canónica', 'cómo se escribe el texto al guardarlo'],
  [COMMANDS_CHAPTER, 'Comandos', 'cambiar un diagrama con comandos en vez de escribirlo'],
  ['workflow', 'Cómo trabajar', 'los pasos recomendados para un agente'],
] as const;

type ChapterId = (typeof CHAPTERS)[number][0] | typeof CORE;

/** The headings of each part, chosen by hand: a new one must be put here. */
const HEADINGS: Readonly<Record<DocFormat, Partial<Record<ChapterId, readonly string[]>>>> = {
  oak: {
    core: ['Lenguaje `.oak` — referencia', '1. Reglas léxicas', '2. Cabecera y directivas', '3. Atributos `[…]`', '4. Posiciones', '5. Conexiones', '6. Tipos'],
    kinds: ['Otras figuras y puntas'],
    flow: ['flow — actividad UML'],
    architecture: ['architecture — contexto, despliegue, C4'],
    gantt: ['gantt'],
    sequence: ['sequence'],
    er: ['er — entidad–relación'],
    class: ['class — clases UML'],
    state: ['state — máquina de estados'],
    mindmap: ['mindmap — mapa mental'],
    gitgraph: ['gitgraph'],
    chart: ['chart', 'Los gráficos nuevos y los datos en un gráfico'],
    sankey: ['sankey — flujo de cantidades (format 3)', '`sankey`: flujo de cantidades'],
    topic: ['topic — temas, particiones y grupos (format 3)', '`topic`: temas, particiones y grupos'],
    wireframe: ['wireframe'],
    styles: [
      '6b. Estilos y colores (`format`, `color`, `style`, `class`)',
      'La llave: `format 2` y `format 3`',
      'Definir',
      'Usar: `class`',
      'Quién gana',
      'Qué toma cada elemento',
      'Qué valor lleva cada propiedad',
      'Transparencia',
      'Nombres que no existen',
      'Un archivo nuevo en un programa anterior',
    ],
    dress: ['Todo se puede cambiar (`format 5`)'],
    shapes: ['7. Formas libres y comentarios (todos los tipos)'],
    motion: [
      '7b. Animación (todos los tipos)',
      '7c. Animaciones, paquetes y acciones (`motion`, `packet`, `icon`, `send`, `play`, `set`, `show`, `hide`)',
      '`motion`: una animación propia',
      '`packet`: lo que viaja por una conexión',
      '`icon`: un icono propio',
      'Límites',
    ],
    actions: ['Las acciones de un paso', 'Quién gana cuando dos cosas cambian lo mismo', 'Las acciones con cada preset', 'En qué archivos se ve', 'Lo que no existe', 'Para que se entienda'],
    'data-tables': [
      '7d. Datos, cuerpos y vistas (format 3)',
      '`dataset`: una tabla de datos',
      'Tabla viva',
      'Medidores',
      'La consulta de datos (`data`)',
      'Mapa de calor (`heat`)',
      'Límites de `format 3`',
      'La imagen quieta',
      'Privacidad',
    ],
    'data-messages': ['`body`: el texto de un mensaje', 'Campos de un paquete', 'Endpoints y latencia', 'Latencias y `trace`'],
    'data-actions': ['Las acciones nuevas', '`on tap`: tocar una pieza'],
    'data-cases': ['`scenario`: casos con su resultado esperado'],
    [FOUR_CHAPTER]: ['7e. Reutilizar y compartir (format 4)', 'Luz y desenfoque', 'Paquetes de estilos (`package`)', 'Elementos: cajas con partes y puertos (`format 6`)'],
    pages: ['8. Páginas'],
    canonical: ['9. Forma canónica y leyes de ida y vuelta'],
  },
  json: {
    core: ['open-arch-kit — guía de specs', 'Reglas de estilo (no negociables)', 'Campos comunes de todo diagrama', 'Conexiones (`edges`)'],
    flow: ['1. Flujo (`type: "flow"`) — actividad UML'],
    architecture: ['2. Arquitectura (`type: "architecture"`) — contexto / despliegue / C4'],
    gantt: ['3. Gantt (`type: "gantt"`) — plan en cascada'],
    sequence: ['4. Secuencia (`type: "sequence"`) — UML'],
    er: ['5. Entidad–relación (`type: "er"`)', 'Exportar ER a SQL y leer una base de datos'],
    class: ['6. Clases (`type: "class"`) — UML'],
    state: ['7. Estados (`type: "state"`) — máquina de estados UML'],
    mindmap: ['8. Mapa mental (`type: "mindmap"`)'],
    gitgraph: ['9. Git (`type: "gitgraph"`)'],
    chart: ['10. Gráfico (`type: "chart"`)'],
    sankey: ['10b. Sankey (`type: "sankey"`) — flujo de cantidades'],
    topic: ['10c. Topic (`type: "topic"`) — particiones y grupos'],
    wireframe: ['11. Wireframe (`type: "wireframe"`)'],
    styles: [
      'Colores libres de los nodos (`fill`, `stroke`)',
      'Borde, degradado y opacidad de los nodos',
      'Estilos y colores con nombre (`format`, `colors`, `styles`, `class`)',
      'Orden de apilado (`z`)',
      'Estilo del texto (`textColor`, `font`, `fontSize`, `align`, `valign`)',
      'Sombra y giro (`shadow`, `rotate`)',
    ],
    dress: ['Todo se puede cambiar (`format 5`)'],
    shapes: ['Formas libres (`shapes`)', 'Comentarios (`comments`)'],
    motion: ['Movimiento de las conexiones (`motion`, `speed`, `travel`)', 'Animación (`animate`, `motions`, `packets`, `icons`)'],
    data: ['Datos, cuerpos y vistas (format 3)'],
    [FOUR_CHAPTER]: ['Reutilizar y compartir (format 4)', 'Elementos (format 6)'],
    pages: ['Páginas (`type: "pages"`)'],
    formats: ['Texto, Mermaid, D2 y Structurizr', 'Estilos en Mermaid'],
    tech: ['Tecnologías (`tech`) e íconos'],
    'code-map': ['Mapa del código y drift', 'Revisar el dibujo (`lint`)'],
    commands: ['Edición con tools del MCP (comandos del editor)'],
    workflow: ['Flujo de trabajo recomendado (agentes)'],
  },
};

/** Small headings that several parts have: they stay with the part that they are in. */
const WITH_THE_PART_BEFORE: readonly string[] = ['En JSON', 'Con el agente y el editor'];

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

function chapterIdOf(format: DocFormat, heading: string): ChapterId | undefined {
  const entries = Object.entries(HEADINGS[format]) as [ChapterId, readonly string[]][];
  return entries.find(([, headings]) => headings.includes(heading))?.[0];
}

/** The headings that nobody put in a chapter yet. */
export const unlistedHeadings = (format: DocFormat, source: string): string[] =>
  guideSections(source).flatMap(({ heading }) => (chapterIdOf(format, heading) || WITH_THE_PART_BEFORE.includes(heading) ? [] : [heading]));

/** Cuts the text of docs/DSL.md or docs/GUIDE.md. Nothing of it is lost: it is all in `core` or in one chapter. */
export function guideBook(format: DocFormat, source: string): GuideBook {
  const parts = new Map<ChapterId, string>();
  const add = (id: ChapterId, text: string): void => void parts.set(id, (parts.get(id) ?? '') + text);
  let current: ChapterId = CORE;
  for (const { heading, text } of guideSections(source)) {
    current = chapterIdOf(format, heading) ?? current;
    add(current, text);
  }
  add(FOUR_CHAPTER, FOUR_NOTE);
  add(COMMANDS_CHAPTER, COMMANDS_NOTE);
  const listed = CHAPTERS.flatMap(([id, title, teaches]) => {
    const text = parts.get(id);
    return text === undefined ? [] : [{ id, title, teaches, text }];
  });
  return {
    format,
    core: parts.get(CORE) ?? '',
    chapters: listed.map(({ id, title, text }) => ({ id, title, text })),
    index: listed.map(({ id, teaches }) => `- ${id}: ${teaches}`).join('\n'),
  };
}

export function chapterOf(book: GuideBook, id: string): Chapter | undefined {
  return book.chapters.find((chapter) => chapter.id === id);
}

/** What a common change does not need of a chapter: it goes only to who asks for the chapter by its id. */
const ASIDE: readonly string[] = ['En JSON', 'Con el agente y el editor', '`icon`: un icono propio', 'Límites', 'En qué archivos se ve', 'Lo que no existe', 'Un archivo nuevo en un programa anterior'];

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
  return `\n## Tipos de diagrama\nElige el que mejor cuente lo pedido:\n${lines.join('\n')}\n`;
}

/** The core and the chapters that a diagram needs, for a model without tools. */
export function guideFor(book: GuideBook, needs: GuideNeeds): string {
  const chosen = neededIds(book, needs).flatMap((id) => chapterOf(book, id)?.text ?? []);
  const choice = needs.type && isTypeChapter(needs.type) ? [] : [typeChoice(book)];
  return [book.core, ...choice, ...chosen].join('');
}
