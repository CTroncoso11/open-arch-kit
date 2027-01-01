import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { GetPromptResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { FOUR_ADVICE } from '../assist/guide-note.js';
import { localTemplates } from '../templates.js';
import { guideText } from '../guide.js';
import { template } from './tools-catalog.js';

const TEMPLATE_URI = 'open-arch-kit://templates';

const userPrompt = (text: string): GetPromptResult => ({ messages: [{ role: 'user', content: { type: 'text', text } }] });

const LANGUAGE_ADVICE = 'Write the texts of the diagram in the language of the person.';
const STYLE_ADVICE = 'When two or more elements have the same look, define it once as a style (color and style lines; `format 6` on the first line of a new file) and give them its class.';
/** Movement is only for who asks for it. */
const motionAdvice = (explain: string): string =>
  `If the person asks for movement, with commands: define the packets (packet_define) and the animations (motion_define), tell the story in few steps with animation_edit (preset scene) and check what happens and when with ${explain}.`;
const EXPLAIN_FILE = 'explain_element, id "animate"';
const EXPLAIN_CLOUD = 'cloud_read_doc, explain "animate"';

const commandAdvice = (tool: string): string => `The commands run in ${tool}: {op: "command", name, args, page?}. command_help lists them and, with names, gives their arguments.`;

/** The same for the data of an architecture. */
const DATA_ADVICE =
  'If the person gives real or sample data (rows, measures, times, JSON bodies): keep them with the commands dataset_edit and body_edit, and show them with set_fields (live table, gauge), endpoint_edit, trace_edit or heat_set. Do not make up measures.';

export function flowchartPrompt(description: string, path?: string, online = false): string {
  const isInCloud = !path && online;
  const target = isInCloud ? 'Create it with cloud_create_doc and give the person the link.' : path ? `Save it in ${path} with diagram_save (render ["svg","png"]).` : 'Save it with diagram_save in the working folder, or give it to render_diagram.';
  return [
    'Draw a flowchart (type flow) with open-arch-kit from this description:',
    '',
    description,
    '',
    'Steps:',
    '1. Read the .oak language with the tool guide (topic "dsl") and its chapter "flow".',
    '2. Look at list_starter_templates (type "flow") in case a template is a good base (get_starter_template).',
    '3. Write the flow in .oak: one node for each step with a verb first, decisions as "decision id \\"Question?\\"" with labeled exits (yes/no), start and end, and lanes (lane) by responsible if there is more than one.',
    '4. Check it with validate (text): it gives all the problems, with their line and how to fix them. Correct them all at once.',
    `5. ${target}`,
    `6. Check the image${isInCloud ? ' (cloud_look)' : ''}: if something is not clear, adjust the labels or the direction (flow right / flow down).`,
    'Style: amber (status prop) only for what is proposed and red (risk) only for risks; do not make up steps that the description does not say.',
    LANGUAGE_ADVICE,
    STYLE_ADVICE,
    FOUR_ADVICE,
    motionAdvice(isInCloud ? EXPLAIN_CLOUD : EXPLAIN_FILE),
    commandAdvice(isInCloud ? 'cloud_edit_doc' : 'canvas_edit (with path)'),
  ].join('\n');
}

export function architecturePrompt(dir: string, outPath?: string, online = false): string {
  if (online && !outPath) {
    return [
      `Build the diagrams of the repository ${dir} in the editor of the person with open-arch-kit.`,
      '',
      'Steps:',
      `1. Call cloud_link_repo with repo "${dir}" and only "arch": it reads the code on this computer and creates the diagram in their account.`,
      '2. Read it with cloud_read_doc and improve it with cloud_edit_doc: zones by layer or deployment, "tech" of the catalog (list_tech, find_icons_for) and connections with their protocol.',
      '3. Look at it with cloud_look and correct what is not clear.',
      '4. Give the person the link (url of cloud_list_docs).',
      LANGUAGE_ADVICE,
      'Do not delete the nodes with "source" by hand: they come from the code.',
      commandAdvice('cloud_edit_doc'),
    ].join('\n');
  }
  const out = outPath ?? `${dir.replace(/[\\/]+$/, '')}/docs/architecture.oak`;
  return [
    `Build the architecture diagram of the repository ${dir} with open-arch-kit.`,
    '',
    'Steps:',
    `1. Call discover_architecture with dir "${dir}" and outPath "${out}": it reads packages, modules, dependencies and external services, with file:line evidence.`,
    '2. Check the result: group in zones (zone) by layer or deployment, give "tech" of the catalog (list_tech, find_icons_for) to databases, queues and clouds, and label the connections with the protocol (HTTP, SQL, events).',
    '3. Use explain_element to check a doubtful node (its connections and the evidence in the code).',
    `4. Edit with canvas_edit with path "${out}" and the commands add_node, style, move and delete; draw it with diagram_save (render ["svg","png"]) or render_diagram.`,
    '5. Later, drift_report compares the diagram with the code and lists what changed.',
    LANGUAGE_ADVICE,
    STYLE_ADVICE,
    FOUR_ADVICE,
    motionAdvice(EXPLAIN_FILE),
    DATA_ADVICE,
    commandAdvice('canvas_edit'),
    'Do not delete the nodes with "source" by hand: they come from the code. What does not come from the code, add it as a node without source.',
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
  JSON.stringify(localTemplates().map(({ id, type, title, description, format }) => ({ id, type, title, description, format, uri: `${TEMPLATE_URI}/${id}` })));

const RESOURCES: readonly TextResource[] = [
  {
    name: 'guide',
    uri: 'open-arch-kit://docs/guide',
    title: 'Diagram guide',
    description: 'The JSON format of the diagrams, the style rules and the icons.',
    mimeType: 'text/markdown',
    text: () => guideText('json'),
  },
  {
    name: 'dsl',
    uri: 'open-arch-kit://docs/dsl',
    title: 'The .oak language',
    description: 'How to write a diagram as .oak text.',
    mimeType: 'text/markdown',
    text: () => guideText('dsl'),
  },
  {
    name: 'templates',
    uri: TEMPLATE_URI,
    title: 'Template list',
    description: 'The starter templates, with the type and the address of each one.',
    mimeType: 'application/json',
    text: templateList,
  },
];

export function registerPromptsAndResources(server: McpServer, online = false): void {
  server.registerPrompt(
    'flowchart_from_description',
    {
      title: 'Flowchart from a description',
      description: 'Turns the description of a process into a flowchart.',
      argsSchema: {
        description: z.string().describe('The process, in your own words.'),
        path: z.string().optional().describe('File where the diagram is saved.'),
      },
    },
    ({ description, path }) => userPrompt(flowchartPrompt(description, path, online)),
  );
  server.registerPrompt(
    'architecture_from_codebase',
    {
      title: 'Architecture from the code',
      description: 'Draws the architecture of a repository from its code.',
      argsSchema: {
        dir: z.string().describe('Folder of the repository.'),
        outPath: z.string().optional().describe('Output file; docs/architecture.oak inside the repository when it is missing.'),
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
        resources: localTemplates().map((t) => ({ uri: `${TEMPLATE_URI}/${t.id}`, name: t.id, title: t.title, description: t.description, mimeType: 'text/plain' })),
      }),
    }),
    { title: 'Text of a template', description: 'The .oak text of a template, by its id.', mimeType: 'text/plain' },
    (uri, { id }) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: template(String(id)).content }] }),
  );
}
