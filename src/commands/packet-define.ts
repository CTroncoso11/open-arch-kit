import { z } from 'zod';
import { iconProblem, isObject, type IconCatalog, type JsonObject } from '../model/index.js';
import { readOwnIcon } from 'oak-format/engine/model/icons/own-svg.js';
import { setDefinition, type DefinitionKind, type DefinitionLevel } from '../model/look/edit.js';
import { iconProblems, packetProblems } from 'oak-format/engine/model/scene/rules.js';
import { commandsTexts } from '../i18n/commands.js';
import { ForceSchema, LevelSchema, nameProblem, nameText, onDefinitions, problemText, runDefinition, seenFrom, withChanges } from './definitions.js';
import type { Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, type Command } from './types.js';

const ACTIONS = ['set_packet', 'rename_packet', 'remove_packet', 'set_icon', 'rename_icon', 'remove_icon'] as const;

const Name = nameText().describe('Nombre del paquete o del ícono propio (minúsculas, números y -).');
const Packet = JsonObjectSchema.describe('Campos del paquete; null quita uno y los demás quedan como están. {} basta para uno nuevo: un punto.');
const Svg = nameText().describe('El texto completo de un archivo .svg (hasta 32 KB): solo formas y degradados, sin textos, imágenes ni scripts.');
const Rename = nameText().describe('Nombre nuevo.');

const PacketArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('set_packet'), name: Name, packet: Packet, level: LevelSchema.optional() }),
    z.object({ action: z.literal('rename_packet'), name: Name, to: Rename, level: LevelSchema.optional() }),
    z.object({ action: z.literal('remove_packet'), name: Name, level: LevelSchema.optional(), force: ForceSchema.optional() }),
    z.object({ action: z.literal('set_icon'), name: Name, svg: Svg, level: LevelSchema.optional() }),
    z.object({ action: z.literal('rename_icon'), name: Name, to: Rename, level: LevelSchema.optional() }),
    z.object({ action: z.literal('remove_icon'), name: Name, level: LevelSchema.optional(), force: ForceSchema.optional() }),
  ],
  { error: () => commandsTexts().look.badAction(ACTIONS.join(', ')) },
);

const DESCRIPTION =
  'Crea, cambia, renombra y borra los paquetes que viajan por las conexiones y los íconos propios del archivo. Un paquete viaja con la acción send de un paso (animation_edit) o pasa siempre por una conexión con carry (style). Acciones (campo action): ' +
  'set_packet {name, packet}: lo crea o cambia solo esos campos: label (texto), icon (list_icons, find_icons_for u own:nombre), color, textColor (paleta, #rrggbb o un color del archivo), size (6 a 64 px, 14 por defecto), shape (circle por defecto, square, diamond, hexagon, pill, o none: solo el ícono), trail (true deja una estela), fields (los datos que lleva, hasta 12: [{name, value, private?}]; private no se muestra), open (arrive: muestra los datos al llegar; always: siempre), headers (true muestra las cabeceras) y body (nombre de un cuerpo de body_edit). ' +
  'set_icon {name, svg}: guarda un ícono propio desde el texto de un .svg; se usa como own:nombre en icon de un nodo o de un paquete. ' +
  'rename_packet y rename_icon {name, to}: cambian el nombre y todos sus usos. ' +
  'remove_packet y remove_icon {name, force?}: se niegan si algo lo usa y dicen dónde; force: true quita también esos usos. ' +
  'En un archivo de varias páginas, level elige file (común) o page. Un solo paso deshacible.';

type Written = { doc: JsonObject; summary: string } | Refusal;

function writtenPacket(file: JsonObject, level: DefinitionLevel, name: string, changes: JsonObject, icons: IconCatalog | undefined): Written {
  const { packets } = level.owner;
  const next = withChanges(isObject(packets) && Object.hasOwn(packets, name) ? packets[name] : undefined, changes);
  const wrong = problemText(packetProblems(name, next)) ?? (typeof changes.icon === 'string' ? iconProblem(changes.icon, icons) : undefined) ?? nameProblem(next, seenFrom(file, level));
  return wrong === undefined ? { doc: setDefinition(file, level.at, 'packets', name, next), summary: commandsTexts().look.setPacket(name) } : { refused: wrong };
}

function writtenIcon(file: JsonObject, { at }: DefinitionLevel, name: string, svg: string): Written {
  const wrong = problemText(iconProblems(name, svg));
  if (wrong !== undefined) return { refused: wrong };
  const read = readOwnIcon(svg);
  return read.ok ? { doc: setDefinition(file, at, 'icons', name, svg), summary: commandsTexts().look.setIcon(name) } : { refused: read.reason };
}

export const packetDefineCommand = defineCommand({
  name: 'packet_define',
  title: 'Paquetes e íconos propios',
  description: DESCRIPTION,
  args: PacketArgsSchema,
  toolShape: {
    action: z.enum(ACTIONS).describe('Qué hacer con el paquete o con el ícono propio.'),
    name: Name,
    packet: Packet.optional(),
    svg: Svg.optional(),
    to: Rename.optional(),
    level: LevelSchema.optional(),
    force: ForceSchema.optional(),
  },
  scope: 'file',
  onPage: true,
  run(file, args, ctx) {
    const { name } = args;
    const kind: DefinitionKind = args.action.endsWith('_icon') ? 'icons' : 'packets';
    const definition = { kind, name, level: args.level };
    return onDefinitions('packet_define', file, () => {
      switch (args.action) {
        case 'set_packet':
          return runDefinition(file, definition, ctx, { do: 'set', write: (level) => writtenPacket(file, level, name, args.packet, ctx.icons) });
        case 'set_icon':
          return runDefinition(file, definition, ctx, { do: 'set', write: (level) => writtenIcon(file, level, name, args.svg) });
        case 'rename_packet':
        case 'rename_icon':
          return runDefinition(file, definition, ctx, { do: 'rename', to: args.to });
        default:
          return runDefinition(file, definition, ctx, { do: 'remove', force: args.force });
      }
    });
  },
});

export const PACKET_COMMANDS: readonly Command[] = [packetDefineCommand];
