import { ZodError } from 'zod';
import { PALETTE } from 'oak-format/engine/specs/color.js';
import { setKeys } from 'oak-format/engine/model/look/animated.js';
import { PAINT_KEYS } from 'oak-format/engine/model/look/resolve.js';
import { commandByName } from '../commands/index.js';
import { SourceError } from '../source.js';
import { PanelRefusal } from './panel-refusal.js';

/* The message of a mistake says what is wrong; this says which command, tool or line of the text solves it. It goes by the field, not by the message. */

type Keys = readonly string[];

interface Fix {
  fits: (keys: Keys) => boolean;
  text: () => string;
}

const last = (keys: Keys): string => keys.filter((key) => !/^\d+$/.test(key)).at(-1) ?? '';
const inAction = (keys: Keys): boolean => keys.includes('actions');
const endsIn =
  (...names: string[]) =>
  (keys: Keys): boolean =>
    names.includes(last(keys));

const FIXES: readonly Fix[] = [
  { fits: endsIn('packet', 'carry'), text: () => 'Paquete: créalo con packet_define {action: "set_packet", name, packet: {label?, color?, …}}, o con la línea `packet <nombre>` en el .oak.' },
  { fits: (keys) => /(^|\.)(table|heat\.data|data\.from)$/.test(keys.join('.')) || (inAction(keys) && endsIn('data')(keys)), text: () => 'Tabla de datos: créala con dataset_edit {action: "create", name, columns, rows} o {name, text}. En la acción value, data es un dato del escenario: agrégalo con scenario_edit {action: "set", id, data}.' },
  { fits: (keys) => keys.includes('seen'), text: () => 'Dato de un escenario: cada nombre de seen tiene que estar en data, y on es el id de una caja (scenario_edit {action: "set", id, data, seen}).' },
  { fits: endsIn('body'), text: () => 'Cuerpo: créalo con body_edit {action: "create", name, text, format?}.' },
  { fits: endsIn('endpoints'), text: () => 'Endpoint: créalo con endpoint_edit {action: "add", box, id, method, url}; se nombra caja.id.' },
  { fits: endsIn('metrics'), text: () => 'Medida: el nombre es el meter de la caja (set_fields {meter, value, max, unit}).' },
  { fits: endsIn('motion'), text: () => 'Animación propia: créala con motion_define {action: "set", name, durationMs, frames}, o con la línea `motion <nombre> 600ms` y sus líneas `at` en el .oak.' },
  { fits: (keys) => inAction(keys) && endsIn('on', 'path', 'from', 'to')(keys), text: () => 'Piezas de una acción: usa ids del diagrama. Una conexión tiene que existir entre las dos piezas (en cualquier sentido): créala con connect.' },
  {
    fits: (keys) => inAction(keys) && keys.includes('look'),
    text: () => `Lo que set cambia · caja: ${setKeys('node').join(', ')} · forma: ${setKeys('shape').join(', ')} · conexión: ${setKeys('edge').join(', ')} · grupo: ${setKeys('zone').join(', ')}.`,
  },
  { fits: endsIn('class'), text: () => 'Estilo: créalo con style_rule {action: "set_style", name: ".nombre", look}, o con la línea `style .nombre [ … ]` en el .oak.' },
  { fits: endsIn(...PAINT_KEYS), text: () => `Color: usa #rrggbb, #rrggbbaa para uno con transparencia (solo en fondos y bordes), la paleta (${Object.keys(PALETTE).join(', ')}) o un color del archivo, que se crea con style_rule {action: "set_color", name, value}.` },
  { fits: endsIn('icon'), text: () => 'Icono: búscalo con find_icons_for. Uno propio se agrega con packet_define {action: "set_icon", name, svg} y se usa como own:<nombre>.' },
  { fits: endsIn('tech'), text: () => 'Tecnología: busca su clave con list_tech o find_icons_for.' },
];

function pathsOf(err: unknown): Keys[] {
  if (err instanceof ZodError) return err.issues.map(({ path }) => path.map(String));
  return err instanceof SourceError || err instanceof PanelRefusal ? err.diagnostics.map(({ path }) => path.split('.')) : [];
}

/** An agent looks for a tool with the name it reads, and most commands are not one. */
const RUN_COMMAND = 'Los comandos corren en canvas_edit o cloud_edit_doc: {op: "command", name, args, page?}. command_help {names} da sus argumentos.';
const namesCommand = (text: string): boolean => (text.match(/\w+/g) ?? []).some((word) => commandByName(word) !== undefined);

const fixesText = (fixes: readonly string[]): string =>
  fixes.length > 0 ? `\n\nCómo arreglarlo:\n- ${fixes.join('\n- ')}${fixes.some(namesCommand) ? `\n${RUN_COMMAND}` : ''}` : '';

/** The commands and tools that do what a command refused to do. */
export const insteadNote = (instead: readonly string[] = []): string => fixesText(instead.map((tool) => `Usa ${tool}.`));

/** How to fix a file that was refused, one line for each kind of mistake; empty when its messages already say all. */
export function fixNote(err: unknown): string {
  const paths = pathsOf(err);
  return fixesText([...new Set(paths.flatMap((keys) => FIXES.filter(({ fits }) => fits(keys)).map(({ text }) => text())))]);
}
