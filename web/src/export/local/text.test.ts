// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useDoc } from '../../store/doc';
import { useCloud } from '../../components/cloud/state';
import type { JsonObject } from 'oak-format/engine/model/model.js';

const FLOW: JsonObject = {
  type: 'flow',
  title: 'Pedido',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Validar' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};

/** What Node writes for FLOW through the cloud docs export. */
const FLOW_JSON = `{
  "type": "flow",
  "title": "Pedido",
  "nodes": [
    {
      "id": "a",
      "label": "Recibir"
    },
    {
      "id": "b",
      "label": "Validar"
    }
  ],
  "edges": [
    {
      "from": "a",
      "to": "b"
    }
  ]
}
`;

/** What Node writes for FLOW through the cloud docs export. */
const FLOW_OAK = 'flow\ntitle "Pedido"\n\na "Recibir"\nb "Validar"\n\na -> b\n';

function openDoc(text: string, title = 'Mi pedido'): void {
  useDoc.setState({ file: 'd1.json', text, saved: text, saveState: 'saved' });
  useCloud.setState({
    current: {
      id: 'd1',
      title,
      format: 'oak',
      kind: 'flow',
      updatedAt: '2026-12-17T10:00:00Z',
      expiresAt: null,
      role: 'owner',
    },
  });
}

beforeEach(() => {
  useDoc.setState({ file: undefined, text: '', saved: '', page: undefined });
  useCloud.setState({ current: undefined });
});

describe('documentFile', () => {
  it('writes the open document as JSON with the title slug and the text of the cloud export', async () => {
    openDoc(JSON.stringify(FLOW));
    const { documentFile } = await import('./index');

    const { blob, name } = documentFile('json');

    expect(name).toBe('mi-pedido.json');
    expect(blob.type).toContain('application/json');
    expect(await blob.text()).toBe(FLOW_JSON);
  });

  it('writes the open document as .oak with the same text and name as the cloud export', async () => {
    openDoc(JSON.stringify(FLOW));
    const { documentFile } = await import('./index');

    const { blob, name } = documentFile('oak');

    expect(name).toBe('mi-pedido.oak');
    expect(blob.type).toContain('text/plain');
    const text = await blob.text();
    expect(text).toBe(FLOW_OAK);
    expect(text.endsWith('\n')).toBe(true);
  });

  it('uses the document title from the cloud store and slugs characters outside a-z', async () => {
    openDoc(JSON.stringify(FLOW), 'Mi pedido (versión final)');
    const { documentFile } = await import('./index');

    expect(documentFile('json').name).toBe('mi-pedido-version-final.json');
  });

  it('throws when the open document is not valid', async () => {
    openDoc('{oops');
    const { documentFile } = await import('./index');

    expect(() => documentFile('oak')).toThrow();
  });
});
