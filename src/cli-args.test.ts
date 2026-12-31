import { describe, expect, it } from 'vitest';
import { millisecondsOf, parseCliArgs } from './cli-args.js';
import { PortSchema } from './serve.js';
import { formatError } from 'oak-format/engine/names.js';

const options = { port: { type: 'string' }, lan: { type: 'boolean' } } as const;
const parse = (args: string[], allowPositionals = true): unknown => parseCliArgs({ args, options, allowPositionals }, 'Uso: prueba');

describe('parseCliArgs', () => {
  it('parses like parseArgs', () => {
    expect(parse(['x', '--port', '1', '--lan'])).toEqual({ values: { port: '1', lan: true }, positionals: ['x'] });
  });

  it('says unknown options, missing values and extra arguments in Spanish, with the usage', () => {
    expect(() => parse(['--bogus'])).toThrow('Opción desconocida: --bogus\n\nUso: prueba');
    expect(() => parse(['--port'])).toThrow('Falta el valor de --port\n\nUso: prueba');
    expect(() => parse(['x'], false)).toThrow('Sobra el argumento x\n\nUso: prueba');
  });
});

describe('millisecondsOf', () => {
  it('reads the seconds of --timeout and refuses what is not a wait', () => {
    expect([millisecondsOf(undefined), millisecondsOf('60'), millisecondsOf('1.5')]).toEqual([undefined, 60_000, 1500]);
    for (const wrong of ['', '0', '-3', 'abc', '3601', 'Infinity']) expect(() => millisecondsOf(wrong), wrong).toThrow('--timeout debe ser un número de segundos de 1 a 3600');
  });
});

describe('PortSchema', () => {
  it('refuses a port that is not a number with a Spanish message without a path', () => {
    const res = PortSchema.safeParse('abc');
    expect(res.success).toBe(false);
    if (!res.success) expect(formatError(res.error)).toBe('• --port debe ser un número.');
  });
});
