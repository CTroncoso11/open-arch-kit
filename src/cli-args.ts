import { parseArgs, type ParseArgsConfig } from 'node:util';

const quoted = (message: string): string => /'([^']+)'/.exec(message)?.[1]?.replace(/ <value>$/, '') ?? '';

const codeOf = (err: unknown): string | undefined => (err instanceof Error && 'code' in err && typeof err.code === 'string' ? err.code : undefined);

/** Node's parseArgs with its English errors (unknown option, missing value) said in Spanish, followed by `usage`. */
export function parseCliArgs<T extends ParseArgsConfig>(config: T, usage: string): ReturnType<typeof parseArgs<T>> {
  try {
    return parseArgs(config);
  } catch (err) {
    const code = codeOf(err);
    const message = err instanceof Error ? err.message : String(err);
    if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') throw new Error(`Opción desconocida: ${quoted(message)}\n\n${usage}`);
    if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
      const option = quoted(message);
      throw new Error(`${message.includes('argument missing') ? `Falta el valor de ${option}` : `Valor inválido para ${option}`}\n\n${usage}`);
    }
    if (code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') throw new Error(`Sobra el argumento ${quoted(message)}\n\n${usage}`);
    throw err;
  }
}

/** The longest wait that can be asked for: a timer of Node takes no more than 24 days, and nobody waits an hour for this. */
export const LONGEST_TIMEOUT_S = 3600;

/** The seconds of `--timeout`, in milliseconds; undefined when it is not given. */
export function millisecondsOf(timeout: string | undefined): number | undefined {
  if (timeout === undefined) return undefined;
  const seconds = Number(timeout);
  if (timeout.trim() === '' || !(seconds >= 1 && seconds <= LONGEST_TIMEOUT_S)) throw new Error(`--timeout debe ser un número de segundos de 1 a ${LONGEST_TIMEOUT_S}: "${timeout}".`);
  return Math.round(seconds * 1000);
}
