import { describe, expect, it } from 'vitest';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { previewDocument } from './preview-data';

const EMPTY: PackageCopy = { version: 2, order: 1 };
const POP = { durationMs: 400, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] };
const DROP = { durationMs: 500, frames: [{ at: 0, y: -60, opacity: 0 }] };

const objects = (list: unknown): JsonObject[] => (Array.isArray(list) ? list.filter(isObject) : []);
const nodesOf = (doc: JsonObject): JsonObject[] => objects(doc.nodes);
const actionsOf = (doc: JsonObject): JsonObject[] => objects(isObject(doc.animate) ? doc.animate.steps : undefined).flatMap((step) => objects(step.actions));

describe('previewDocument', () => {
  it('holds the package whole, with its colours, constants and format', () => {
    const doc = previewDocument({ ...EMPTY, title: 'Acme look', colors: { brand: '#c33c00' }, values: { version: '2.1' }, motions: { beat: POP } }, 'acme/brand');
    expect(doc).toMatchObject({ type: 'flow', format: 4, title: 'Acme look', colors: { brand: '#c33c00' }, values: { version: '2.1' }, motions: { beat: POP } });
    expect(isObject(doc.packages) && doc.packages['acme/brand']).toMatchObject({ version: 2, order: 1 });
  });

  it('has a box for each template, without the word that all their names start with', () => {
    const doc = previewDocument({ ...EMPTY, templates: { 'aws-api': { tech: 'aws.apigateway' }, 'aws-s3': { tech: 'aws.s3' }, 'aws-own-name': { label: 'Mine' } }, styles: { '.aws-data': { order: 1, fill: '#fff' } } }, 'acme/aws');
    expect(nodesOf(doc).map(({ as, label }) => [as, label])).toEqual([['aws-api', 'Api'], ['aws-own-name', undefined], ['aws-s3', 'S3']]);
  });

  it('has a box for each icon, and one for each style beside a box without any', () => {
    const icon = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    expect(nodesOf(previewDocument({ ...EMPTY, icons: { bell: icon, flag: icon, team: icon } }, 'a/b')).map((node) => node.icon)).toEqual(['own:bell', 'own:flag', 'own:team']);
    const styled = previewDocument({ ...EMPTY, title: 'Terra', styles: { node: { order: 1, radius: 14 }, '.warm': { order: 2, fill: 'amber' }, '.moss': { order: 3, fill: 'green' } } }, 'a/b');
    expect(nodesOf(styled).map(({ label, class: style }) => [label, style])).toEqual([['Terra', undefined], ['Moss', 'moss'], ['Warm', 'warm']]);
  });

  it('never has more than six boxes, all joined', () => {
    const styles = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`.s${i}`, { order: i + 1, fill: '#fff' }]));
    const doc = previewDocument({ ...EMPTY, styles }, 'a/b');
    expect(nodesOf(doc)).toHaveLength(6);
    expect(objects(doc.edges)).toHaveLength(5);
  });

  it('plays each transition and each effect on its own box, named after it', () => {
    const doc = previewDocument({ ...EMPTY, transitions: { drop: DROP, tilt: DROP }, motions: { beat: POP }, effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target' }] } } }, 'a/b');
    expect(actionsOf(doc)).toEqual([
      { do: 'show', on: ['box-1'], with: 'drop' },
      { do: 'show', on: ['box-2'], with: 'tilt' },
      { do: 'run', effect: 'alert', on: 'box-3' },
    ]);
    expect(nodesOf(doc).map(({ label }) => label)).toEqual(['Drop', 'Tilt', 'Alert']);
  });

  it('plays one movement on all the boxes, which then say what they are', () => {
    const doc = previewDocument({ ...EMPTY, motions: { beat: POP } }, 'a/b');
    expect(actionsOf(doc).map(({ do: what, motion, on }) => [what, motion, on])).toEqual([['play', 'beat', 'box-1'], ['play', 'beat', 'box-2'], ['play', 'beat', 'box-3']]);
    expect(nodesOf(doc).map(({ label }) => label)).toEqual(['Web', 'API', 'DB']);
  });

  it('sends a packet along the connections when nothing in the package moves', () => {
    const doc = previewDocument({ ...EMPTY, packets: { mail: { label: 'Mail' } }, styles: { '.a': { order: 1, fill: '#fff' } } }, 'a/b');
    expect(actionsOf(doc)).toEqual([
      { do: 'send', packet: 'mail', path: ['box-1', 'box-2'] },
      { do: 'send', packet: 'mail', path: ['box-1', 'box-3'] },
    ]);
  });

  it('still draws a small sample for an empty package with an unsafe name', () => {
    const doc = previewDocument(EMPTY, '__proto__/x y');
    expect(isObject(doc.packages) && Object.hasOwn(doc.packages, 'oak/preview')).toBe(true);
    expect(nodesOf(doc)).toHaveLength(3);
  });
});
