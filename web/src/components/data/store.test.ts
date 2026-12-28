// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { DatumKey } from './kinds';
import { openData, useDataPanel } from './store';

const STOCK: DatumKey = { kind: 'value', caseId: 'normal', name: 'stock' };
const ORDER: DatumKey = { kind: 'packet', name: 'pedido', level: 'file' };
const now = () => useDataPanel.getState();

beforeEach(() => useDataPanel.setState(useDataPanel.getInitialState()));

describe('the panel of the data', () => {
  it('opens with one kind, or with one datum open among all of them', () => {
    openData('table');
    expect(now()).toMatchObject({ open: true, kind: 'table', editing: undefined });
    openData(ORDER);
    expect(now()).toMatchObject({ open: true, kind: undefined, editing: ORDER });
    openData();
    expect(now()).toMatchObject({ open: true, kind: undefined, editing: undefined });
  });

  it('closes what is open when it closes, when the kind changes and in the step of the type', () => {
    for (const leave of [() => now().setOpen(false), () => now().setKind('body'), () => now().setAdding(true)]) {
      openData(STOCK);
      leave();
      expect(now().editing).toBeUndefined();
    }
    now().edit(STOCK);
    expect(now().isAdding).toBe(false);
  });

  it('what was made just now is forgotten when another one opens', () => {
    now().setMade(STOCK);
    now().edit({ ...STOCK });
    expect(now().made).toEqual(STOCK);
    now().edit(ORDER);
    expect(now().made).toBeUndefined();
  });
});
