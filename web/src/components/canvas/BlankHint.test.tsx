// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { BlankHint } from './CanvasOverlays';

setupDom();

const HINT = /Lienzo en blanco/;
const EMPTY: JsonObject = { type: 'flow', nodes: [], edges: [] };

const open = (doc: JsonObject): void => {
  openPartDoc(doc, 'flow');
  usePreview.setState({ html: '<html></html>' });
};

afterEach(() => {
  useDoc.setState({ access: 'edit' });
  usePreview.setState({ html: undefined });
});

describe('BlankHint', () => {
  it('shows the hint on an empty diagram', () => {
    open(EMPTY);
    render(<BlankHint />);
    expect(screen.getByText(HINT)).toBeTruthy();
  });

  it('hides it once the diagram has an element', () => {
    open({ ...EMPTY, nodes: [{ id: 'a', label: 'A' }] });
    render(<BlankHint />);
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it.each(['view', 'comment'] as const)('hides it for %s access', (access) => {
    open(EMPTY);
    useDoc.setState({ access });
    render(<BlankHint />);
    expect(screen.queryByText(HINT)).toBeNull();
  });
});
