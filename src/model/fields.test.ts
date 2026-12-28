import { describe, expect, it } from 'vitest';
import { acceptedFieldKeys, fieldSchema, fieldSetFor, iconProblem, isContentField, isStyleField, shapeFieldSchema } from './fields.js';
import { lookKeys } from 'oak-format/engine/model/look/table.js';
import type { IconCatalog } from 'oak-format/engine/model/icons/types.js';

const ICONS: IconCatalog = {
  libs: () => [],
  has: (name) => name === 'aws4:lambda',
  search: () => [],
};

describe('fields', () => {
  it('maps each graph kind and target to its inspector role', () => {
    expect(fieldSetFor('architecture', 'node')).toBe('archNode');
    expect(fieldSetFor('flow', 'node')).toBe('flowNode');
    expect(fieldSetFor('er', 'node')).toBe('erEntity');
    expect(fieldSetFor('class', 'node')).toBe('classItem');
    expect(fieldSetFor('state', 'node')).toBe('stateNode');
    expect(fieldSetFor('architecture', 'zone')).toBe('zone');
    expect(fieldSetFor('class', 'zone')).toBe('namespace');
    expect(fieldSetFor('state', 'zone')).toBe('stateNode');
    expect(fieldSetFor('er', 'edge')).toBe('erRelation');
    expect(fieldSetFor('class', 'edge')).toBe('classRelation');
    expect(fieldSetFor('state', 'edge')).toBe('transition');
    expect(fieldSetFor('flow', 'lane')).toBe('lane');
    expect(fieldSetFor('flow', 'root')).toBe('root');
  });

  it('lists the content keys each role accepts and narrows them by shape kind', () => {
    expect(acceptedFieldKeys('archNode')).toEqual(expect.arrayContaining(['kind', 'tech', 'icon', 'stereotype', 'lines', 'width', 'variant', 'box3d']));
    expect(acceptedFieldKeys('flowNode')).toEqual(expect.arrayContaining(['sub', 'kind', 'tech', 'icon']));
    expect(acceptedFieldKeys('erEntity')).toEqual(['columns']);
    expect(acceptedFieldKeys('classItem')).toEqual(expect.arrayContaining(['kind', 'stereotype', 'attributes', 'methods']));
    expect(acceptedFieldKeys('stateNode')).toEqual(expect.arrayContaining(['kind', 'entry', 'do', 'exit', 'note']));
    expect(acceptedFieldKeys('zone')).toEqual(expect.arrayContaining(['kind', 'note']));
    expect(acceptedFieldKeys('namespace')).toEqual([]);
    expect(acceptedFieldKeys('lane')).toEqual([]);
    expect(acceptedFieldKeys('edge')).toEqual(expect.arrayContaining(['kind', 'fromCard', 'toCard', 'fromRole', 'toRole']));
    expect(acceptedFieldKeys('erRelation')).toEqual(expect.arrayContaining(['fromCard', 'toCard', 'identifying']));
    expect(acceptedFieldKeys('erRelation')).not.toContain('fromRole');
    expect(acceptedFieldKeys('classRelation')).toEqual(expect.arrayContaining(['kind', 'fromCard', 'toCard', 'fromRole', 'toRole']));
    expect(acceptedFieldKeys('transition')).toEqual(expect.arrayContaining(['kind', 'fromCard', 'toRole']));
    expect(acceptedFieldKeys('root')).toEqual(['kicker', 'lead', 'direction', 'iconColor', 'lang', 'legend']);
    expect(acceptedFieldKeys('shape', 'rect')).toEqual([]);
    expect(acceptedFieldKeys('shape', 'icon')).toEqual(['icon']);
    expect(acceptedFieldKeys('shape', 'table')).toEqual(['rows', 'header']);
    expect(acceptedFieldKeys('shape', 'list')).toEqual(['rows', 'header', 'listStyle']);
    expect(isContentField('archNode', 'kind')).toBe(true);
    expect(isContentField('archNode', 'fill')).toBe(false);
  });

  it('recognises style keys', () => {
    for (const key of ['fill', 'stroke', 'z', 'color', 'route', 'line', 'weight', 'start', 'end', 'status', 'textColor', 'font', 'fontSize', 'align', 'valign', 'preset', 'relation', 'direction', 'fixed', 'shadow', 'motion', 'speed']) {
      expect(isStyleField(key)).toBe(true);
    }
    for (const role of ['node', 'edge', 'relation', 'shape', 'arrow'] as const) for (const key of lookKeys(role)) expect(isStyleField(key), key).toBe(true);
    expect(isStyleField('kind')).toBe(false);
    expect(isStyleField('rotate')).toBe(false);
  });

  it('validates values with the role schema in Spanish', () => {
    expect(fieldSchema('archNode', 'kind')?.safeParse('system').success).toBe(true);
    const badKind = fieldSchema('archNode', 'kind')?.safeParse('nope');
    expect(badKind?.success).toBe(false);
    if (badKind && !badKind.success) expect(badKind.error.issues[0]?.message).toMatch(/valor no válido/);
    expect(fieldSchema('archNode', 'width')?.safeParse(200).success).toBe(true);
    expect(fieldSchema('archNode', 'width')?.safeParse(0).success).toBe(false);
    expect(fieldSchema('archNode', 'box3d')?.safeParse(true).success).toBe(true);
    expect(fieldSchema('erEntity', 'columns')?.safeParse([{ name: 'id', key: 'pk' }]).success).toBe(true);
    expect(fieldSchema('erEntity', 'columns')?.safeParse([{ type: 'uuid' }]).success).toBe(false);
    expect(fieldSchema('erRelation', 'fromCard')?.safeParse('zero-many').success).toBe(true);
    expect(fieldSchema('erRelation', 'fromCard')?.safeParse('x').success).toBe(false);
  });

  it('ignores tech keys in icons unless the node accepts them', () => {
    expect(iconProblem('db')).toBeUndefined();
    expect(iconProblem('own:caja', ICONS)).toBeUndefined();
    expect(iconProblem('own:Mal nombre', ICONS)).toMatch(/ícono desconocido/);
    expect(iconProblem('aws4:lambda', ICONS)).toBeUndefined();
    expect(iconProblem('aws4:nope', ICONS)).toMatch(/ícono desconocido/);
    expect(iconProblem('aws4:Bad Key')).toMatch(/ícono desconocido/);
    expect(iconProblem('gcp.cloudrun')).toMatch(/ícono desconocido/);
    expect(iconProblem('d')).toMatch(/ícono desconocido/);
    expect(iconProblem('')).toMatch(/vacío/);
  });

  it('keeps shape content schemas for rows and header', () => {
    expect(shapeFieldSchema('rows')?.safeParse([['a', 'b']]).success).toBe(true);
    expect(shapeFieldSchema('rows')?.safeParse('x').success).toBe(false);
    expect(shapeFieldSchema('header')?.safeParse(true).success).toBe(true);
    expect(shapeFieldSchema('listStyle')?.safeParse('bullet').success).toBe(true);
    expect(shapeFieldSchema('listStyle')?.safeParse('x').success).toBe(false);
  });
});
