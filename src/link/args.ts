import { parseCliArgs } from '../cli-args.js';
import { maxFilesOf } from '../cli-options.js';
import { LINK_KINDS, type LinkKind, type LinkOptions } from './run.js';

export const DEFAULT_SERVER = 'http://localhost:4900';

export type LinkArgs = Pick<LinkOptions, 'repo' | 'to' | 'token' | 'watch' | 'propose' | 'only' | 'maxFiles' | 'name'>;

export const linkUsage = `Uso: open-arch-kit link <repo> [--to ${DEFAULT_SERVER}] [--token T] [--watch] [--propose | --apply] [--only arch|classes|er] [--max-files n] [--name "Conector"]

Mapea el repositorio y crea o actualiza sus diagramas en el servidor colaborativo:
"<repo> · Arquitectura", "<repo> · Clases" (uno por módulo si es grande) y "<repo> · Datos"
(si hay modelo de datos: Prisma, TypeORM, MikroORM, Sequelize, Django o migraciones SQL).
Conserva lo hecho a mano (posiciones, estilos, títulos, notas); lo que ya no está en el código se marca.

  --to URL         servidor (por defecto OAK_SERVER_URL o ${DEFAULT_SERVER})
  --token T        token personal, necesario en la nube (por defecto OAK_TOKEN)
  --watch          sigue corriendo y actualiza al cambiar archivos o el commit
  --propose        no cambia los diagramas: deja una propuesta que se aplica o descarta en el panel
                   (por defecto con --watch)
  --apply          aplica los cambios directo, también con --watch
  --only KIND      solo "arch" (arquitectura), "classes" (clases) o "er" (datos)
  --max-files N    cuántos archivos leer como máximo; si no alcanza, avisa y no marca nada como perdido
  --name TEXTO     nombre que ven los demás en la sala (por defecto "Conector · <repo>")`;

const isKind = (text: string): text is LinkKind => LINK_KINDS.some((k) => k === text);

function isUrl(text: string): boolean {
  try {
    return /^https?:$/.test(new URL(text).protocol);
  } catch {
    return false;
  }
}

/** Reads the arguments after `link`. Throws a Spanish message when they are wrong. */
export function parseLinkArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): LinkArgs {
  const { values, positionals } = parseCliArgs({
    args: argv,
    allowPositionals: true,
    options: {
      to: { type: 'string' },
      token: { type: 'string' },
      watch: { type: 'boolean', default: false },
      propose: { type: 'boolean' },
      apply: { type: 'boolean' },
      only: { type: 'string' },
      'max-files': { type: 'string' },
      name: { type: 'string' },
    },
  }, linkUsage);
  const [repo, ...extra] = positionals;
  if (repo === undefined) throw new Error(`Falta la carpeta del repositorio.\n\n${linkUsage}`);
  if (extra.length > 0) throw new Error(`Sobran argumentos: ${extra.join(' ')}\n\n${linkUsage}`);
  const only = values.only;
  if (only !== undefined && !isKind(only)) throw new Error(`--only acepta "arch", "classes" o "er", no "${only}".`);
  if (values.propose && values.apply) throw new Error(`Usa --propose o --apply, no los dos.\n\n${linkUsage}`);
  const propose = values.propose ? true : values.apply ? false : undefined;
  const to = values.to ?? (env.OAK_SERVER_URL?.trim() || DEFAULT_SERVER);
  if (!isUrl(to)) throw new Error(`--to no es una URL válida: ${to}`);
  const token = values.token ?? (env.OAK_TOKEN?.trim() || undefined);
  return {
    repo,
    to,
    watch: values.watch,
    ...(propose !== undefined && { propose }),
    ...(token !== undefined && { token }),
    ...(only !== undefined && { only }),
    ...(values['max-files'] !== undefined && { maxFiles: maxFilesOf(values['max-files']) }),
    ...(values.name !== undefined && { name: values.name }),
  };
}
