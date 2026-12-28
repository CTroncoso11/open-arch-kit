// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { analyze } from 'oak-format/engine/analysis/analyze.js';
import { describe, expect, it } from 'vitest';
import { attachCollab, detachCollab, useDoc, type CollabLink } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useWorkspace } from '../../store/workspace';
import { useTextCursors } from '../../sync/text-cursor-store';
import { EMPTY_VOCAB, setupDom } from '../../test/setup-dom';
import { CodeEditor } from './CodeEditor';

setupDom();

const BEFORE = '{\n  "type": "flow",\n  "nodes": [{ "id": "a" }]\n}\n';
const AFTER = '{\n  "type": "flow",\n  "nodes": [{ "id": "a", "status": "risk" }]\n}\n';

describe('CodeEditor', () => {
  it('Ctrl+Z y Ctrl+Y en el código usan el historial del panel (también los cambios hechos en el lienzo)', () => {
    useDoc.setState({ file: 'flujo.json', text: BEFORE, saved: BEFORE, loading: false, access: 'edit' });
    useDoc.getState().setText(AFTER, 'push');
    render(<CodeEditor />);
    const code = screen.getByRole('combobox', { name: 'Código JSON del spec' });
    code.focus();

    const undo = fireEvent.keyDown(code, { key: 'z', ctrlKey: true });
    expect(undo).toBe(false);
    expect(useDoc.getState().text).toBe(BEFORE);
    expect(code).toHaveProperty('value', BEFORE);

    fireEvent.keyDown(code, { key: 'y', ctrlKey: true });
    expect(useDoc.getState().text).toBe(AFTER);
    fireEvent.keyDown(code, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(code, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(code).toHaveProperty('value', AFTER);
  });

  it('completa una clase del archivo sin comillas y marca en su línea la que no existe', async () => {
    useWorkspace.setState({ vocab: EMPTY_VOCAB });
    Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true });
    const text = 'flow right format 2\nstyle .critico [weight: 3]\na "A" [class: ]\n';
    useDoc.setState({ file: 'flujo.oak', text, saved: text, loading: false, access: 'edit' });
    const { container } = render(<CodeEditor />);
    const code = screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Código .oak del spec' });
    code.focus();
    code.setSelectionRange(text.indexOf(' ]') + 1, text.indexOf(' ]') + 1);
    fireEvent.keyDown(code, { key: ' ', code: 'Space', ctrlKey: true });
    expect(await screen.findByRole('option', { name: /^critico/ })).toBeTruthy();
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(code.value).toContain('a "A" [class: critico]');
    expect(code.selectionStart).toBe(code.value.indexOf('critico]') + 'critico'.length);

    const wrong = text.replace('class: ', 'class: critco');
    act(() => {
      useDoc.setState({ text: wrong });
      usePreview.setState({ problems: analyze(wrong).problems, analyzed: wrong });
    });
    const marks = [...container.querySelectorAll('.decoration-wavy')];
    expect(marks.map((mark) => mark.textContent)).toEqual(['critco']);
    expect(container.querySelector('[title*="critco"]')?.textContent).toBe('3');
  });

  describe('shared text', () => {
    const typed: [string, string][] = [];
    const link: CollabLink = {
      access: 'edit',
      online: () => true,
      push: () => undefined,
      hold: () => undefined,
      undo: () => undefined,
      redo: () => undefined,
      type: (next, prev) => void typed.push([next, prev]),
    };
    const open = (code: string): HTMLTextAreaElement => {
      typed.length = 0;
      attachCollab('d1.json', link);
      useDoc.setState({ text: code, code, loading: false });
      render(<CodeEditor />);
      const area = screen.getByRole('combobox', { name: 'Código JSON del spec' });
      if (!(area instanceof HTMLTextAreaElement)) throw new Error('no textarea');
      return area;
    };

    it('shows the shared text, and letters others type before the cursor move it with its text', () => {
      const area = open(BEFORE);
      useDoc.setState({ text: '{}' });
      expect(area.value).toBe(BEFORE);
      const at = BEFORE.indexOf('"a"');
      area.focus();
      area.setSelectionRange(at, at + 3);
      act(() => useDoc.setState({ code: BEFORE.replace('"flow"', '"flow", "title": "X"') }));
      expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe('"a"');
      detachCollab();
    });

    it('what is typed goes to the shared text on top of letters that arrived meanwhile', () => {
      const area = open(BEFORE);
      const theirs = BEFORE.replace('"flow"', '"flow2"');
      area.value = BEFORE.replace('"a"', '"ab"');
      useDoc.setState({ code: theirs });
      fireEvent.input(area);
      const merged = theirs.replace('"a"', '"ab"');
      expect(typed).toEqual([[merged, theirs]]);
      expect(area.value).toBe(merged);
      detachCollab();
    });

    it('draws the cursors of the others with their names', () => {
      open(BEFORE);
      act(() => useTextCursors.setState({ cursors: [{ clientId: '2', name: 'Beto', color: '#3355aa', anchor: 3, head: 9 }] }));
      expect(screen.getByText('Beto')).toBeTruthy();
      act(() => useTextCursors.setState({ cursors: [] }));
      expect(screen.queryByText('Beto')).toBeNull();
      detachCollab();
    });
  });
});
