import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { GetPromptResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { FOUR_ADVICE } from '../assist/guide-note.js';
import { TEMPLATES } from '../templates.js';
import { guideText } from '../guide.js';
import { template } from './tools-catalog.js';

const TEMPLATE_URI = 'open-arch-kit://templates';

const userPrompt = (text: string): GetPromptResult => ({ messages: [{ role: 'user', content: { type: 'text', text } }] });

const STYLE_ADVICE = 'Cuando dos o más elementos lleven el mismo aspecto, defínelo una vez como estilo (format 2, líneas color y style) y dales su class.';
/** Movement is only for who asks for it. */
const motionAdvice = (explain: string): string =>
  `Si la persona pide movimiento, con comandos: define los paquetes (packet_define) y las animaciones (motion_define), cuenta la historia en pocos pasos con animation_edit (preset scene) y revisa qué pasa y cuándo con ${explain}.`;
const EXPLAIN_FILE = 'explain_element, id "animate"';
const EXPLAIN_CLOUD = 'cloud_read_doc, explain "animate"';

const commandAdvice = (tool: string): string => `Los comandos corren en ${tool}: {op: "command", name, args, page?}. command_help los lista y, con names, da sus argumentos.`;

/** The same for the data of an architecture. */
const DATA_ADVICE =
  'Si la persona da datos reales o de ejemplo (filas, medidas, tiempos, cuerpos JSON): guárdalos con los comandos dataset_edit y body_edit, y muéstralos con set_fields (tabla viva, medidor), endpoint_edit, trace_edit o heat_set. No inventes medidas.';

export function flowchartPrompt(description: string, path?: string, online = false): string {
  const isInCloud = !path && online;
  const target = isInCloud ? 'Créalo con cloud_create_doc y dale el enlace a la persona.' : path ? `Guárdalo en ${path} con diagram_save (render ["svg","png"]).` : 'Guárdalo con diagram_save en la carpeta de trabajo, o pásalo a render_diagram.';
  return [
    'Dibuja un diagrama de flujo (type flow) con open-arch-kit a partir de esta descripción:',
    '',
    description,
    '',
    'Pasos:',
    '1. Lee el lenguaje .oak con la tool guide (topic "dsl") y su chapter "flow".',
    '2. Mira list_starter_templates (proceso-aprobacion, onboarding-usuario) por si una plantilla sirve de base (get_starter_template).',
    '3. Escribe el flujo en .oak: un nodo por paso con verbo en infinitivo, decisiones como "decision id \\"¿Pregunta?\\"" con salidas etiquetadas (sí/no), start y end, carriles (lane) por responsable si hay más de uno.',
    '4. Valida con validate (text): dice todos los errores, con su línea y cómo arreglarlos. Corrígelos de una vez.',
    `5. ${target}`,
    `6. Revisa la imagen${isInCloud ? ' (cloud_look)' : ''}: si algo no se entiende, ajusta etiquetas o la dirección (flow right / flow down).`,
    'Estilo: ámbar (status prop) solo para lo propuesto y rojo (risk) solo para riesgos; no inventes pasos que la descripción no diga.',
    STYLE_ADVICE,
    FOUR_ADVICE,
    motionAdvice(isInCloud ? EXPLAIN_CLOUD : EXPLAIN_FILE),
    commandAdvice(isInCloud ? 'cloud_edit_doc' : 'canvas_edit (con path)'),
  ].join('\n');
}

export function architecturePrompt(dir: string, outPath?: string, online = false): string {
  if (online && !outPath) {
    return [
      `Arma los diagramas del repositorio ${dir} en el editor de la persona con open-arch-kit.`,
      '',
      'Pasos:',
      `1. Llama a cloud_link_repo con repo "${dir}" y only "arch": lee el código en este equipo y crea el diagrama en su cuenta.`,
      '2. Léelo con cloud_read_doc y mejóralo con cloud_edit_doc: zonas por capa o despliegue, "tech" del catálogo (list_tech, find_icons_for) y conexiones con su protocolo.',
      '3. Míralo con cloud_look y corrige lo que no se entienda.',
      '4. Dale el enlace a la persona (url de cloud_list_docs).',
      'No borres los nodos con "source" a mano: vienen del código.',
      commandAdvice('cloud_edit_doc'),
    ].join('\n');
  }
  const out = outPath ?? `${dir.replace(/[\\/]+$/, '')}/docs/arquitectura.oak`;
  return [
    `Arma el diagrama de arquitectura del repositorio ${dir} con open-arch-kit.`,
    '',
    'Pasos:',
    `1. Llama a discover_architecture con dir "${dir}" y outPath "${out}": lee paquetes, módulos, dependencias y servicios externos, con evidencia file:line.`,
    '2. Revisa el resultado: agrupa en zonas (zone) por capa o despliegue, pon "tech" del catálogo (list_tech, find_icons_for) a bases de datos, colas y nubes, y etiqueta las conexiones con el protocolo (HTTP, SQL, eventos).',
    '3. Usa explain_element para revisar un nodo dudoso (sus conexiones y la evidencia en el código).',
    `4. Edita con canvas_edit pasando path "${out}" y los comandos add_node, style, move y delete; dibújalo con diagram_save (render ["svg","png"]) o render_diagram.`,
    '5. Más adelante, drift_report compara el diagrama con el código y lista lo que cambió.',
    STYLE_ADVICE,
    FOUR_ADVICE,
    motionAdvice(EXPLAIN_FILE),
    DATA_ADVICE,
    commandAdvice('canvas_edit'),
    'No borres los nodos con "source" a mano: vienen del código. Lo que no sale del código, agrégalo como nodo sin source.',
  ].join('\n');
}

interface TextResource {
  name: string;
  uri: string;
  title: string;
  description: string;
  mimeType: string;
  text: () => string;
}

const templateList = (): string =>
  JSON.stringify(TEMPLATES.map(({ id, type, title, description, format }) => ({ id, type, title, description, format, uri: `${TEMPLATE_URI}/${id}` })));

const RESOURCES: readonly TextResource[] = [
  {
    name: 'guide',
    uri: 'open-arch-kit://docs/guide',
    title: 'Guía de los diagramas',
    description: 'El formato JSON de los diagramas, las reglas de estilo y los íconos.',
    mimeType: 'text/markdown',
    text: () => guideText('json'),
  },
  {
    name: 'dsl',
    uri: 'open-arch-kit://docs/dsl',
    title: 'Lenguaje .oak',
    description: 'Cómo escribir un diagrama como texto .oak.',
    mimeType: 'text/markdown',
    text: () => guideText('dsl'),
  },
  {
    name: 'templates',
    uri: TEMPLATE_URI,
    title: 'Lista de plantillas',
    description: 'Las plantillas de inicio, con su tipo y la dirección de cada una.',
    mimeType: 'application/json',
    text: templateList,
  },
];

export function registerPromptsAndResources(server: McpServer, online = false): void {
  server.registerPrompt(
    'flowchart_from_description',
    {
      title: 'Diagrama de flujo desde una descripción',
      description: 'Convierte la descripción de un proceso en un diagrama de flujo.',
      argsSchema: {
        description: z.string().describe('El proceso, contado con tus palabras.'),
        path: z.string().optional().describe('Archivo donde guardar el diagrama.'),
      },
    },
    ({ description, path }) => userPrompt(flowchartPrompt(description, path, online)),
  );
  server.registerPrompt(
    'architecture_from_codebase',
    {
      title: 'Arquitectura desde el código',
      description: 'Dibuja la arquitectura de un repositorio a partir de su código.',
      argsSchema: {
        dir: z.string().describe('Carpeta del repositorio.'),
        outPath: z.string().optional().describe('Archivo de salida; si falta, se usa docs/arquitectura.oak dentro del repositorio.'),
      },
    },
    ({ dir, outPath }) => userPrompt(architecturePrompt(dir, outPath, online)),
  );

  for (const { name, uri, text, ...meta } of RESOURCES) {
    server.registerResource(name, uri, meta, () => ({ contents: [{ uri, mimeType: meta.mimeType, text: text() }] }));
  }

  server.registerResource(
    'template',
    new ResourceTemplate(`${TEMPLATE_URI}/{id}`, {
      list: () => ({
        resources: TEMPLATES.map((t) => ({ uri: `${TEMPLATE_URI}/${t.id}`, name: t.id, title: t.title, description: t.description, mimeType: 'text/plain' })),
      }),
    }),
    { title: 'Texto de una plantilla', description: 'El texto .oak de una plantilla, por su id.', mimeType: 'text/plain' },
    (uri, { id }) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: template(String(id)).content }] }),
  );
}
