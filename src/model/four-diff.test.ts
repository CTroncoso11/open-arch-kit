import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { speakIn } from '../i18n/request-lang.js';
import { summarize, proposalOf } from '../link/proposal.js';
import { ProposalSchema } from '../sync/proposal.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { diffDocs, diffSummary, isChanged, withDefinitions } from './diff.js';
import { fourChanges } from './four-diff.js';

const before: JsonObject = {
  type: 'flow',
  format: 4,
  values: { version: '2.1', old: 'x' },
  templates: { service: { tech: 'nestjs' } },
  transitions: { drop: { durationMs: 500, frames: [{ at: 0 }] } },
  effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target' }] } },
  packages: { 'acme/brand': { version: 1, order: 1, colors: { brand: '#c33c00' } } },
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
};

const after: JsonObject = {
  ...before,
  values: { version: '2.2', added: 'y' },
  templates: { service: { tech: 'fastify' }, box: { class: 'critico' } },
  transitions: {},
  effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target', times: 2 }] } },
  packages: { 'acme/brand': { version: 2, order: 1, colors: { brand: '#0055aa' } } },
};

describe('what changed in the definitions of format 4', () => {
  it('says it in words for values, templates, transitions, effects and packages', () => {
    const words = fourChanges(before, after);
    expect(words).toEqual([
      'constante version: "2.1" → "2.2"',
      'constante old borrada',
      'constante added agregada',
      'plantilla service cambiada (tech)',
      'plantilla box agregada',
      'transición drop borrada',
      'efecto alert cambiado',
      'paquete acme/brand: versión 1 → 2',
    ]);
  });

  it('says it in English when the editor asks for it', () => {
    const words = speakIn('en', () => fourChanges(before, after));
    expect(words).toEqual(expect.arrayContaining(['constant version: "2.1" → "2.2"', 'template box added', 'package acme/brand: version 1 → 2']));
  });

  it('says which parts of a package changed when its version is the same', () => {
    const byHand = { ...before, packages: { 'acme/brand': { version: 1, order: 1, colors: { brand: '#0055aa' }, icons: { logo: '<svg/>' } } } };
    expect(fourChanges(before, byHand)).toEqual(['paquete acme/brand cambiado (colores, íconos)']);
  });

  it('says it of the pages too, and never takes the connections of a state diagram for transitions', () => {
    const file = (value: string, label: string): JsonObject => ({
      type: 'pages',
      format: 4,
      values: { v: value },
      pages: [
        { id: 'p', name: 'P', diagram: { type: 'flow', nodes: [], edges: [], values: { w: value } } },
        { id: 's', name: 'S', diagram: { type: 'state', states: [{ id: 'a' }], transitions: [{ from: 'a', to: 'a', label }] } },
      ],
    });
    expect(fourChanges(file('1', 'x'), file('2', 'y'))).toEqual(['constante v: "1" → "2"', 'página p: constante w: "1" → "2"']);
  });

  it('is empty for documents without definitions or without changes', () => {
    expect(fourChanges({ type: 'flow', nodes: [] }, { type: 'flow', nodes: [] })).toEqual([]);
    expect(fourChanges(before, structuredClone(before))).toEqual([]);
  });

  it('appears in the one-line summary and counts as a change', () => {
    const diff = withDefinitions(diffDocs(resolveLook(before), resolveLook(after)), before, after);
    expect(isChanged(diff)).toBe(true);
    expect(diffSummary(diff)).toContain('constante version: "2.1" → "2.2"');
    expect(withDefinitions(diff, before, before)).toEqual(diff);
  });

  it('summarizes proposals in words and keeps them in the proposal summary', () => {
    const summary = summarize(before, after);
    expect(summary.definitions).toEqual(expect.arrayContaining(['efecto alert cambiado', 'plantilla box agregada']));
    const { meta } = proposalOf(before, after, { repo: 'shop', at: '2026-12-28T00:00:00Z' });
    expect(ProposalSchema.parse(meta).summary.definitions).toEqual(summary.definitions);
  });
});
