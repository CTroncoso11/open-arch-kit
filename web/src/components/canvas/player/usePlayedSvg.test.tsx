// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { LocalExport } from '../../../export/local/types';
import { useDoc } from '../../../store/doc';
import { setupDom } from '../../../test/setup-dom';
import { usePlayedSvg } from './usePlayedSvg';

setupDom();

const exported = vi.hoisted(() => vi.fn<(request: LocalExport) => Promise<{ blob: Blob; timeline: undefined }>>());
vi.mock('../../../export/local/index', () => ({ exportLocally: exported }));
vi.mock('../../../export/local/fonts', () => ({ fontFaceCss: () => Promise.resolve('') }));

const OPEN = '{"type":"flow","nodes":[],"edges":[]}';
const made: Blob[] = [];

beforeEach(() => {
  made.length = 0;
  exported.mockReset().mockImplementation(async ({ text }) => ({ blob: new Blob([`<svg><!--${text}--></svg>`]), timeline: undefined }));
  URL.createObjectURL = (blob: Blob) => `blob:${made.push(blob)}`;
  URL.revokeObjectURL = vi.fn();
  useDoc.setState({ file: 'd.json', text: OPEN, page: undefined, loading: false });
});

it('plays the document', async () => {
  const { result } = renderHook(() => usePlayedSvg('walkthrough', 0));
  expect(result.current).toMatchObject({ url: undefined, loading: true });
  await waitFor(() => expect(result.current).toMatchObject({ url: 'blob:1', loading: false }));
  expect(exported).toHaveBeenCalledWith(expect.objectContaining({ file: 'd.json', text: OPEN, format: 'svg-animated', options: { motion: 'walkthrough' } }));
});

it('plays another text in its place, as a change that nobody applied yet, and makes it again when it says something else', async () => {
  const { result, rerender, unmount } = renderHook(({ text }) => usePlayedSvg('walkthrough', 0, { instead: { text, page: 'p2' } }), { initialProps: { text: 'uno' } });
  await waitFor(() => expect(result.current.url).toBe('blob:1'));
  expect(exported).toHaveBeenLastCalledWith(expect.objectContaining({ file: 'd.json', text: 'uno', page: 'p2' }));
  rerender({ text: 'uno' });
  expect(exported).toHaveBeenCalledTimes(1);
  rerender({ text: 'dos' });
  expect(result.current).toMatchObject({ url: undefined, loading: true });
  await waitFor(() => expect(result.current.url).toBe('blob:2'));
  expect(exported).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'dos' }));
  unmount();
  expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:2');
});

it('says why it could not', async () => {
  exported.mockRejectedValue(new Error('no hay sitio'));
  const { result } = renderHook(() => usePlayedSvg('walkthrough', 0));
  await waitFor(() => expect(result.current).toMatchObject({ error: 'no hay sitio', loading: false }));
});
