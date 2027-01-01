import { z } from 'zod';
import { iconProblem, isObject, type IconCatalog, type JsonObject } from '../model/index.js';
import { readOwnIcon } from 'oak-format/engine/model/icons/own-svg.js';
import { setDefinition, type DefinitionKind, type DefinitionLevel } from '../model/look/edit.js';
import { iconProblems, packetProblems } from 'oak-format/engine/model/scene/rules.js';
import { commandsTexts } from '../i18n/commands.js';
import { ForceSchema, LevelSchema, nameProblem, nameText, onDefinitions, problemText, runDefinition, seenFrom, withChanges, type Written } from './definitions.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, type Command } from './types.js';

const ACTIONS = ['set_packet', 'rename_packet', 'remove_packet', 'set_icon', 'rename_icon', 'remove_icon'] as const;

const Name = nameText().describe('Name of the packet or the own icon (lowercase letters, numbers and -).');
const Packet = JsonObjectSchema.describe('Packet fields; null removes one and the others stay as they are. {} is enough for a new one: a dot.');
const Svg = nameText().describe('The full text of an .svg file (up to 32 KB): only shapes and gradients, no text, images or scripts.');
const Rename = nameText().describe('New name.');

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
  'Creates, changes, renames and deletes the packets that travel along connections and the file\'s own icons. A packet travels with the send action of a step (animation_edit) or always moves along a connection with carry (style). Actions (action field): ' +
  'set_packet {name, packet}: creates it or changes only those fields: label (text), icon (list_icons, find_icons_for or own:name), color, textColor (palette, #rrggbb or a color of the file), size (6 to 64 px, 14 by default), shape (circle by default, square, diamond, hexagon, pill, or none: only the icon), trail (true leaves a trail), fields (the data it carries, up to 12: [{name, value, private?}]; private is not shown), open (arrive: shows the data on arrival; always: always), headers (true shows the headers) and body (name of a body from body_edit). ' +
  'set_icon {name, svg}: saves an own icon from the text of an .svg; use it as own:name in the icon of a node or a packet. ' +
  'rename_packet and rename_icon {name, to}: change the name and all its uses. ' +
  'remove_packet and remove_icon {name, force?}: refuse if something uses it and say where; force: true also removes those uses. ' +
  'In a file with several pages, level picks file (shared) or page. One undoable step.';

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

const packetDefineCommand = defineCommand({
  name: 'packet_define',
  title: 'Packets and own icons',
  description: DESCRIPTION,
  args: PacketArgsSchema,
  toolShape: {
    action: z.enum(ACTIONS).describe('What to do with the packet or the own icon.'),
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
