import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { guarded } from './draw-source.js';
import { UnsupportedConversionError } from 'oak-format/engine/dsl/index.js';
import { failureOf, HttpError, SpecError } from 'oak-format/engine/failure.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';

const diagnostic: Diagnostic = { line: 2, col: 3, endCol: 4, message: 'mal', path: 'nodes.0' };
const FLOW = JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }], edges: [] });

describe('failureOf', () => {
  it('maps a SpecError to 422 with its diagnostics', () => {
    const err = new SpecError([diagnostic]);
    expect(err.message).toBe('L2:3  nodes.0: mal');
    expect(failureOf(err)).toEqual({ status: 422, error: err.message, errors: [diagnostic] });
  });

  it('maps an HttpError to its status', () => {
    expect(failureOf(new HttpError(404, 'x'))).toEqual({ status: 404, error: 'x' });
  });

  it('maps a ZodError to 400 with its formatted issues', () => {
    const err = new ZodError([{ code: 'custom', path: ['nodes', 0, 'id'], message: 'id inválido' }]);
    expect(failureOf(err)).toEqual({ status: 400, error: '• nodes.0.id: id inválido' });
  });

  it('maps an UnsupportedConversionError to 400', () => {
    expect(failureOf(new UnsupportedConversionError('no'))).toEqual({ status: 400, error: 'no' });
  });

  it('maps any other error to 500 with its message', () => {
    expect(failureOf(new Error('roto'))).toEqual({ status: 500, error: 'roto' });
    expect(failureOf(42)).toEqual({ status: 500, error: '42' });
  });

  const internalError = Object.assign(new Error('boom'), { name: 'InternalError' });

  it.each([
    ['Chrome stack overflow', new RangeError('Maximum call stack size exceeded')],
    ['Chrome stack overflow with a final dot', new RangeError('Maximum call stack size exceeded.')],
    ['Firefox stack overflow by name', internalError],
    ['Firefox stack overflow by message', new Error('too much recursion')],
  ])('maps %s to 422 tooDeep', (_name, err) => {
    expect(failureOf(err)).toEqual({ status: 422, error: serverTexts().live.tooDeep });
  });

  it.each([
    ['Chrome stack overflow', new RangeError('Maximum call stack size exceeded')],
    ['Firefox stack overflow by name', internalError],
    ['Firefox stack overflow by message', new Error('too much recursion')],
  ])('lets %s through guarded and maps it to tooDeep', async (_name, err) => {
    const caught = await guarded('flow.json', FLOW, () => Promise.reject(err)).catch((e: unknown) => e);
    expect(caught).toBe(err);
    expect(failureOf(caught)).toEqual({ status: 422, error: serverTexts().live.tooDeep });
  });

  it('keeps other errors that mention a call stack as their normal error', () => {
    expect(failureOf(new Error('no existe el nodo "call stack"'))).toEqual({ status: 500, error: 'no existe el nodo "call stack"' });
    expect(failureOf(new Error('Maximum call stack size exceeded'))).toEqual({
      status: 500,
      error: 'Maximum call stack size exceeded',
    });
    expect(failureOf(new RangeError('Maximum call stack size exceeded in a label'))).toEqual({
      status: 500,
      error: 'Maximum call stack size exceeded in a label',
    });
    const icon = new ZodError([{ code: 'custom', path: ['nodes', 0, 'icon'], message: 'unknownIcon("call stack")' }]);
    expect(failureOf(icon)).toEqual({ status: 400, error: '• nodes.0.icon: unknownIcon("call stack")' });
  });

  it('does not treat an ordinary error mentioning a call stack as tooDeep inside guarded', async () => {
    const err = new Error('unknownIcon("call stack")');
    const caught = await guarded('flow.json', FLOW, () => Promise.reject(err)).catch((e: unknown) => e);
    expect(caught).toBeInstanceOf(SpecError);
    expect(failureOf(caught)).toMatchObject({ status: 422 });
    expect(failureOf(caught).error).not.toBe(serverTexts().live.tooDeep);
  });
});
