import { z } from 'zod';
import { iconNotices } from 'oak-format/engine/model/four/notices.js';
import type { ReadPack } from 'oak-format/engine/model/four/pack.js';
import { isChangedByHand } from 'oak-format/engine/model/four/pack-hash.js';
import { packageUses } from 'oak-format/engine/model/four/pack-uses.js';
import { packageProblems } from 'oak-format/engine/model/four/rules.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { hasDefinition } from '../model/look/edit.js';
import { removePackage, usesOfPackage } from '../model/look/packages.js';
import { commandsTexts } from '../i18n/commands.js';
import { ForceSchema, nameText, onDefinitions, placesText, problemText, touchedBy } from './definitions.js';
import { isRefusal, type Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, edited, type Command, type CommandResult, type PackTools } from './types.js';
import { droppedActions, newProblem } from './wrongs.js';

/* The copies of packages that a file carries. They come from other people, so each one is checked whole before it goes in. */

const ACTIONS = ['add', 'update', 'remove'] as const;

const Pack = nameText().describe('Texto de un archivo .oakpack: una línea package dueño/nombre versión y lo que lleva dentro.');
const Name = nameText().describe('Nombre del paquete: dueño/nombre.');
const Copy = JsonObjectSchema.describe('La copia ya leída, como va en packages del archivo; con name.');

const PackageArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('add'), pack: Pack.optional(), copy: Copy.optional(), name: Name.optional() }),
    z.object({ action: z.literal('update'), pack: Pack.optional(), copy: Copy.optional(), name: Name.optional() }),
    z.object({ action: z.literal('remove'), name: Name, force: ForceSchema.optional() }),
  ],
  { error: () => commandsTexts().look.badAction(ACTIONS.join(', ')) },
);
type PackageArgs = z.output<typeof PackageArgsSchema>;
type Given = Extract<PackageArgs, { action: 'add' | 'update' }>;

function readGiven({ pack, copy, name }: Given, packs: PackTools): ReadPack | Refusal {
  if (pack !== undefined) {
    const read = packs.readPack(pack);
    return 'errors' in read ? { refused: read.errors.join('; ') } : read.pack;
  }
  if (copy === undefined || name === undefined) return { refused: commandsTexts().four.needsPack };
  // The file gives it its place.
  const whole = { ...copy, order: 1 };
  const wrong = problemText(packageProblems(name, whole));
  if (wrong !== undefined) return { refused: wrong };
  const found = definitionsIn({ packages: { [name]: whole } }).packages?.[name];
  if (!found) return { refused: commandsTexts().four.needsPack };
  const notDrawn = problemText(iconNotices(found));
  return notDrawn === undefined ? { name, copy: found } : { refused: notDrawn };
}

function write(file: JsonObject, args: Given, packs: PackTools | undefined): CommandResult | Refusal {
  const t = commandsTexts();
  if (!packs) return { refused: t.four.packsNotReady };
  const read = readGiven(args, packs);
  if (isRefusal(read)) return read;
  const { name, copy } = read;
  const isThere = hasDefinition(file, 'packages', name);
  if (args.action === 'add' && isThere) return { refused: t.look.taken(name) };
  if (args.action === 'update' && !isThere) return { refused: t.four.packageNone(name) };
  const next = packs.withPackage(file, read);
  const lost = newProblem(file, next);
  const result = edited(file, next, [], t.four.packageSet(name, copy.version, isChangedByHand(copy)));
  return lost === undefined ? result : { ...result, detail: lost };
}

function remove(file: JsonObject, name: string, force = false): CommandResult | Refusal {
  const t = commandsTexts();
  if (!hasDefinition(file, 'packages', name)) return { refused: t.four.packageNone(name) };
  const count = packageUses(file, name);
  const uses = usesOfPackage(file, name);
  if (!force && count + uses.length > 0) return { refused: t.four.packageInUse(name, Math.max(count, uses.length), placesText(file, uses)) };
  const next = removePackage(file, name);
  return edited(file, next, touchedBy(uses), `${t.common.removed(name)}${droppedActions(file, next)}`);
}

export const packageEditCommand = defineCommand({
  name: 'package_edit',
  title: 'Paquetes de estilos',
  description:
    'Agrega, actualiza y quita los paquetes que lleva el archivo: una copia con nombre dueño/nombre y versión, con colores, estilos, plantillas, efectos, transiciones, animaciones e íconos que el archivo usa por su nombre, o como paquete.nombre. Acciones (campo action): ' +
    'add {pack} o {name, copy}: pone la copia; se niega si el archivo ya tiene ese paquete. ' +
    'update {pack} o {name, copy}: cambia la copia entera por otra versión, en su mismo lugar, y dice si algo del archivo se queda sin un nombre que tenía. ' +
    'remove {name, force?}: se niega si algo lo usa y dice dónde; force: true quita también lo que se queda sin definición. ' +
    'pack es el texto de un .oakpack. Lo propio del archivo gana al paquete con el mismo nombre. Un solo paso deshacible.',
  args: PackageArgsSchema,
  toolShape: {
    action: z.enum(ACTIONS).describe('Qué hacer con el paquete.'),
    pack: Pack.optional(),
    copy: Copy.optional(),
    name: Name.optional(),
    force: ForceSchema.optional(),
  },
  scope: 'file',
  run: (file, args, { packs }) => onDefinitions('package_edit', file, () => (args.action === 'remove' ? remove(file, args.name, args.force) : write(file, args, packs))),
});

export const PACKAGE_COMMANDS: readonly Command[] = [packageEditCommand];
