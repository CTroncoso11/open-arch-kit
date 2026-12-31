// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { readScene } from 'oak-format/engine/scene/index.js';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { setupDom } from '../../test/setup-dom';
import { stage } from '../canvas/canvas-fixture';
import { STEPS, withSteps } from './cases-fixture';
import { useCaseResults } from './useCaseResults';

vi.mock('oak-format/engine/scene/index.js', { spy: true });
setupDom();

const file = (expected: number, label = '201'): JsonObject => ({
  ...withSteps([]),
  packets: { pedido: { label: 'POST /pedidos' }, creado: { label } },
  scenarios: [{ id: 'good', title: 'Good', expect: expected, steps: structuredClone(STEPS) }, { id: 'other', title: 'Other', steps: structuredClone(STEPS) }],
});
const draw = async (doc: JsonObject): Promise<string> => (await renderDiagram(parseDiagram(structuredClone(doc)), { editor: true })).svg;
const write = (doc: JsonObject): void => act(() => useDoc.getState().setText(JSON.stringify(doc)));
const arrive = (html: string): void => act(() => usePreview.setState({ html, source: useDoc.getState().text, error: undefined }));

describe('the results of the cases', () => {
  beforeEach(async () => {
    stage(file(201));
    usePreview.setState({ html: await draw(file(201)), source: useDoc.getState().text, page: '', error: undefined });
    vi.mocked(readScene).mockClear();
  });

  it('wait for the drawing of an edit, and are counted once for it', async () => {
    const { result } = renderHook(() => useCaseResults(true));
    expect(result.current.get('good')?.isAsExpected).toBe(true);
    const before = result.current;
    // Made first: while the test waits, the page draws the edit too.
    const next = `${await draw(file(402))} `;
    vi.mocked(readScene).mockClear();
    write(file(402));
    expect(result.current).toBe(before);
    expect(readScene).not.toHaveBeenCalled();
    arrive(next);
    expect(result.current.get('good')?.isAsExpected).toBe(false);
    expect(readScene).toHaveBeenCalledTimes(1);
  });

  it('do not wait for a drawing that failed', () => {
    const { result } = renderHook(() => useCaseResults(true));
    write(file(402));
    act(() => usePreview.setState({ error: 'no' }));
    expect(result.current.get('good')?.isAsExpected).toBe(false);
  });

  it('read a drawing once for the list and for the case that opens', () => {
    renderHook(() => useCaseResults(true));
    const { result } = renderHook(() => useCaseResults(true, 'good'));
    expect([...result.current.keys()]).toEqual(['good']);
    expect(readScene).toHaveBeenCalledTimes(1);
  });

  it('are none while the drawing is the one of another page', () => {
    const { result } = renderHook(() => useCaseResults(true));
    act(() => usePreview.setState({ page: 'two' }));
    expect(result.current.size).toBe(0);
  });
});
