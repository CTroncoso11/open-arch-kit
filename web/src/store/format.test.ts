// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setupDom } from '../test/setup-dom';
import { openPartDoc } from '../components/inspector/parts/test-utils';
import { useDoc } from './doc';
import { watchFormatRaise } from './format-raised';
import { formatTooNew } from './format-support';
import { defineValue } from './four-commands';
import { useUi } from './ui';

setupDom();

describe('a file for a newer Oak', () => {
  it.each([
    ['flow right format 9\na "A"\n', true],
    ['# nota: format 2\n\nflow right format 9\n', true],
    ['flow right format 4\na "A"\n', false],
    ['flow "El format 9 es nuevo" right format 2\n', false],
    ['flow right\na "format 9"\n', false],
    ['{\n  "type": "flow",\n  "format": 9\n}\n', true],
    ['{ "type": "flow", "format": 2, "nodes": [{ "id": "a", "format": 9 }] }', false],
    ['{ "format": 9, ', false],
  ])('%j → %s', (text, expected) => expect(formatTooNew(text)).toBe(expected));
});

describe('the notice of a raised format', () => {
  const OLD = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
  const RAISED = 'Este archivo ahora necesita un Oak más nuevo.';
  let stop = (): void => undefined;
  const toast = (): string | undefined => useUi.getState().toast;
  beforeEach(() => {
    stop = watchFormatRaise();
  });
  afterEach(() => stop());

  it('is said once, not again after undo and redo', () => {
    openPartDoc(OLD, 'flow');
    defineValue({ action: 'set', name: 'version', value: '1' });
    expect(toast()).toBe(RAISED);
    useUi.setState({ toast: undefined });
    useDoc.getState().undo();
    useDoc.getState().redo();
    defineValue({ action: 'set', name: 'otra', value: '1' });
    expect(toast()).toBeUndefined();
  });

  it('is not said for a file that is opened like that, whose text comes later', () => {
    openPartDoc(OLD, 'flow');
    useDoc.setState({ file: 'nuevo.json', loading: true });
    useDoc.setState({ text: JSON.stringify({ ...OLD, format: 4 }) });
    useDoc.setState({ loading: false });
    defineValue({ action: 'set', name: 'version', value: '1' });
    expect(toast()).toBeUndefined();
  });

  it('a package that is only tried does not count', () => {
    openPartDoc(OLD, 'flow');
    useDoc.setState({ comparing: true, text: JSON.stringify({ ...OLD, format: 4 }) });
    useDoc.setState({ text: JSON.stringify(OLD) });
    useDoc.setState({ comparing: false });
    expect(toast()).toBeUndefined();
  });
});
