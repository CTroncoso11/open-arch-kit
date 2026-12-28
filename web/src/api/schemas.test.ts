import { describe, expect, it } from 'vitest';
import {
  ConvertResultSchema,
  DIAGRAM_TYPES,
  LiveFileSchema,
  PreviewErrorSchema,
  PreviewMetaSchema,
  SourceFormatSchema,
} from './schemas';

const FORMATS = ['json', 'oak', 'mermaid', 'd2', 'structurizr', 'excalidraw'] as const;

describe('LiveFileSchema', () => {
  const base = { path: 'a.json', kind: 'flow', title: 'Flujo', valid: true };

  it('defaults format to json', () => {
    expect(LiveFileSchema.parse(base).format).toBe('json');
  });

  it.each([...DIAGRAM_TYPES, 'pages'])('accepts kind %s', (kind) => {
    expect(LiveFileSchema.parse({ ...base, kind }).kind).toBe(kind);
  });

  it.each(FORMATS)('accepts format %s', (format) => {
    expect(LiveFileSchema.parse({ ...base, format }).format).toBe(format);
  });

  it('lists exactly 13 diagram kinds and 6 source formats', () => {
    expect(DIAGRAM_TYPES).toHaveLength(13);
    expect(SourceFormatSchema.options).toEqual([...FORMATS]);
  });

  it('rejects unknown kinds and formats', () => {
    expect(LiveFileSchema.safeParse({ ...base, kind: 'pie' }).success).toBe(false);
    expect(LiveFileSchema.safeParse({ ...base, format: 'yaml' }).success).toBe(false);
    expect(LiveFileSchema.safeParse({ path: 'a.json', kind: 'flow' }).success).toBe(false);
  });
});

describe('PreviewMetaSchema', () => {
  it.each(DIAGRAM_TYPES)('accepts diagram kind %s', (kind) => {
    const meta = { kind, nodes: 3, edges: 2, width: 640, height: 480 };
    expect(PreviewMetaSchema.parse(meta)).toEqual(meta);
  });

  it('rejects a diagram without size and unknown kinds', () => {
    expect(PreviewMetaSchema.safeParse({ kind: 'flow', nodes: 1, edges: 0 }).success).toBe(false);
    expect(PreviewMetaSchema.safeParse({ kind: 'pie', nodes: 1, edges: 0, width: 1, height: 1 }).success).toBe(false);
  });
});

describe('ConvertResultSchema', () => {
  it('defaults losses to an empty list', () => {
    expect(ConvertResultSchema.parse({ text: 'x', from: 'mermaid' })).toEqual({ text: 'x', losses: [], from: 'mermaid' });
  });

  it('keeps reported losses and rejects an unknown source format', () => {
    expect(ConvertResultSchema.parse({ text: 'x', losses: ['estilo'], from: 'oak' }).losses).toEqual(['estilo']);
    expect(ConvertResultSchema.safeParse({ text: 'x', from: 'yaml' }).success).toBe(false);
  });
});

describe('PreviewErrorSchema', () => {
  it('defaults errors to an empty list', () => {
    expect(PreviewErrorSchema.parse({ error: 'falló' })).toEqual({ error: 'falló', errors: [] });
  });

  it('parses diagnostics', () => {
    const diag = { line: 2, col: 1, endCol: 5, message: 'nodo desconocido', path: 'nodes.0' };
    expect(PreviewErrorSchema.parse({ error: 'inválido', errors: [diag] }).errors).toEqual([diag]);
  });

  it('rejects a diagnostic missing fields', () => {
    expect(PreviewErrorSchema.safeParse({ error: 'x', errors: [{ line: 1 }] }).success).toBe(false);
  });
});
