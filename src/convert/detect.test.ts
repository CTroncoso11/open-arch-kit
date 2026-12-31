import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectFormat, type ImportFormat } from './index.js';

describe('detectFormat', () => {
  it('uses the file extension first', () => {
    expect(detectFormat('anything', 'a.mmd')).toBe('mermaid');
    expect(detectFormat('anything', 'diagramas/b.MERMAID')).toBe('mermaid');
    expect(detectFormat('a -> b', 'c.d2')).toBe('d2');
    expect(detectFormat('workspace {}', 'arq.dsl')).toBe('structurizr');
  });

  it('recognizes Mermaid headers after front-matter, directives and comments', () => {
    expect(detectFormat('flowchart LR\n a --> b')).toBe('mermaid');
    expect(detectFormat('---\ntitle: x\n---\n%%{init: {}}%%\n%% hola\nsequenceDiagram\n A->>B: x')).toBe('mermaid');
    for (const h of ['graph TD', 'stateDiagram-v2', 'erDiagram', 'classDiagram', 'mindmap', 'gitGraph', 'gantt', 'pie', 'xychart-beta', 'architecture-beta', 'journey']) {
      expect(detectFormat(`${h}\n`), h).toBe('mermaid');
    }
  });

  it('recognizes Structurizr workspaces and bare models', () => {
    expect(detectFormat('/* c */\nworkspace "Banco" {\n model {\n }\n}')).toBe('structurizr');
    expect(detectFormat('!identifiers hierarchical\nworkspace {}')).toBe('structurizr');
    expect(detectFormat('model {\n u = person "Usuario"\n}')).toBe('structurizr');
  });

  it('recognizes D2 by its statements', () => {
    expect(detectFormat('# comentario\ndirection: right\nx -> y')).toBe('d2');
    expect(detectFormat('aws: AWS {\n  db: RDS { shape: cylinder }\n}\nuser -> aws.db: SQL\n')).toBe('d2');
    expect(detectFormat('a <-> b\nb -- c\nc.shape: circle')).toBe('d2');
  });

  it('detects every bundled fixture by content alone', () => {
    const dirs: [string, ImportFormat][] = [
      ['mermaid', 'mermaid'],
      ['d2', 'd2'],
      ['structurizr', 'structurizr'],
    ];
    for (const [dir, format] of dirs) {
      const path = join(import.meta.dirname, 'fixtures', dir);
      for (const file of readdirSync(path)) expect(detectFormat(readFileSync(join(path, file), 'utf8')), file).toBe(format);
    }
  });

  it('handles CRLF text and D2 block strings, and does not mistake D2 keys for Mermaid headers', () => {
    expect(detectFormat('explanation: |md\r\n  # Título\r\n|\r\nexplanation.shape: rectangle\r\n')).toBe('d2');
    expect(detectFormat('timeline mixer: "" {\n  a -> b\n}')).toBe('d2');
    expect(detectFormat('graph LR; A-->B;')).toBe('mermaid');
    expect(detectFormat('gitGraph TB:\n commit')).toBe('mermaid');
  });

  it('recognizes Excalidraw by file name and by its JSON type', () => {
    expect(detectFormat('{}', 'boceto.excalidraw')).toBe('excalidraw');
    expect(detectFormat('{}', 'dir/Boceto.EXCALIDRAW.json')).toBe('excalidraw');
    expect(detectFormat('﻿  {"type": "excalidraw", "version": 2, "elements": []}\n')).toBe('excalidraw');
    expect(detectFormat('{"type":"excalidraw/clipboard","elements":[]}')).toBe('excalidraw');
    expect(detectFormat('{"type": "flow", "title": "excalidraw"}')).toBeUndefined();
    expect(detectFormat('{"type": "excalidraw", "elements": [')).toBeUndefined();
    expect(detectFormat('flowchart LR\n  a["excalidraw"] --> b')).toBe('mermaid');
  });

  it('returns undefined for unknown or empty text', () => {
    expect(detectFormat('')).toBeUndefined();
    expect(detectFormat('{"type": "flow"}')).toBeUndefined();
    expect(detectFormat('Hola, esto es un párrafo de texto.\nOtra línea normal.')).toBeUndefined();
  });

  it('takes a first word with an arrow, a colon or a point after it for a D2 name', () => {
    for (const word of ['graph', 'timeline', 'gantt', 'pie']) for (const rest of [' -> api', ' <- api', ' -- api', '.x -> api', ': Name\nx -> api']) expect(detectFormat(`${word}${rest}\n`), word + rest).toBe('d2');
    expect(detectFormat('graph TD\n a --> b')).toBe('mermaid');
    const start = performance.now();
    detectFormat(`graph${' '.repeat(50_000)}x`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
