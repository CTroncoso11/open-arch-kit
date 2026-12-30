import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { validateSource } from './assist/validate.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import * as vocab from 'oak-format/engine/dsl/vocab.js';
import { guideText } from './guide.js';
import {
  ACTIONS_MAX, ACTION_LEVELS_MAX, FRAMES_MAX, ICONS_BYTES_MAX, ICONS_MAX, ICON_BYTES_MAX, MOTION_MAX_MS, MOTION_MIN_MS, PACKETS_ON_SCREEN_MAX, REPEAT_MAX, SCENE_MAX_MS, SEND_EVERY_MS, SEND_LEGS_MAX, SEND_LEG_MS, SET_MS, SHOW_MS,
} from 'oak-format/engine/model/limits.js';
import { frameKeys, isFrameKey, setKeys } from 'oak-format/engine/model/look/animated.js';
import { lookKeys, type DressRole, type LookRole } from 'oak-format/engine/model/look/table.js';
import { LOOK_LIMIT } from 'oak-format/engine/model/look/rules.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { ROOT } from './root.js';
import { EXAMPLES } from './test-utils/examples.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';

const read = (...path: string[]): string => readFileSync(join(ROOT, ...path), 'utf8');
const blocksOf = (text: string, lang = ''): string[] => [...text.matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)].flatMap(([, tag, body]) => (tag === lang && body !== undefined ? [body] : []));
const named = (blocks: string[]): [string, string][] => blocks.map((block, i) => [`${i + 1}: ${block.split('\n', 1)[0] ?? ''}`, block]);
const HEAD = new RegExp(`^(?:${[...DIAGRAM_TYPES, 'pages'].join('|')})\\b`);
const isWhole = (block: string): boolean => HEAD.test(block);

const DSL = read('docs', 'DSL.md');
const DSL_BLOCKS = blocksOf(DSL);
const jsonBlocks = (text: string): [string, string][] => named(blocksOf(text, 'json').filter((block) => /^\{[\s\S]*"type"/.test(block) && !block.includes('"..."')));

describe('every example of the docs parses, passes the check and is drawn', () => {
  test.each(named(DSL_BLOCKS.filter(isWhole)))('DSL.md %s', async (_name, text) => {
    expect(await validateSource(text, 'oak')).toEqual([]);
  });

  test.each(named(blocksOf(read('README.md')).filter(isWhole)))('README.md %s', async (_name, text) => {
    expect(await validateSource(text, 'oak')).toEqual([]);
  });

  test.each([...jsonBlocks(DSL), ...jsonBlocks(read('docs', 'GUIDE.md'))])('JSON %s', async (_name, text) => {
    expect(await validateSource(text, 'json')).toEqual([]);
  });

  test.each(EXAMPLES.filter(([file]) => file.endsWith('.oak')))('examples/%s', async (_file, path) => {
    expect(await validateSource(readFileSync(path, 'utf8'), 'oak')).toEqual([]);
  });

  test.each(named(DSL_BLOCKS.filter((block) => !isWhole(block))))('DSL.md, loose lines %s', (_name, text) => {
    expect(parseOak(`flow right format 2\n${text}`).errors).toEqual([]);
  });
});

describe('docs/DSL.md, text and data', () => {
  const blocks = blocksOf(DSL).filter((b) => vocab.DIAGRAM_TYPES.some((t) => b.startsWith(`${t}\n`) || b.startsWith(`${t} `)));

  test('has one example per type', () => {
    expect(new Set(blocks.map((b) => b.split(/\s/, 1)[0])).size).toBe(vocab.DIAGRAM_TYPES.length);
  });

  test('multi-page examples parse, validate and round-trip', () => {
    const pages = [...DSL.matchAll(/```\n(pages[\s\S]*?)```/g)].map((m) => m[1] ?? '');
    expect(pages.length).toBeGreaterThan(0);
    for (const text of pages) {
      const r = parseOak(text);
      expect(r.errors).toEqual([]);
      expect(() => checkDiagram(r.data)).not.toThrow();
      expect(parseOak(toOak(r.data)).data).toEqual(r.data);
    }
  });

  test.each(blocks.map((b) => [b.split('\n', 1)[0], b] as const))('example «%s» parses, validates and round-trips', (_head, text) => {
    const r = parseOak(text);
    expect(r.errors).toEqual([]);
    expect(() => checkDiagram(r.data)).not.toThrow();
    expect(parseOak(toOak(r.data)).data).toEqual(r.data);
  });
});

describe('the rule that the docs give for times that do not meet', () => {
  test.each(['DSL.md', 'GUIDE.md'])('%s says it so', (name) => {
    expect(readFileSync(join(ROOT, 'docs', name), 'utf8')).toContain(
      'Si en 20 segundos los tiempos no coinciden en un cuadro entero, Oak los cambia un 2 % como máximo para que la vuelta cierre. Si eso no alcanza, prueba lo mismo hasta 40 segundos y después hasta 60. Y si coincidieran todavía más tarde, los cambia lo menos que puede.',
    );
  });
});

/** The rows of the tables whose first column has properties and whose next `roles` columns say yes or no; `rest` is what comes after them. */
const markRows = (roles: number, more: number): { keys: string[]; marks: string[]; rest: string[] }[] =>
  [...DSL.matchAll(/^\| ((?:`\w+`(?:, )?)+) \| (.+) \|$/gm)].flatMap(([, keys = '', cells = '']) => {
    const all = cells.split(' | ');
    const marks = all.slice(0, roles);
    return all.length === roles + more && marks.every((mark) => /^(?:sí|—)/.test(mark)) ? [{ keys: [...keys.matchAll(/\w+/g)].map(([key]) => key), marks, rest: all.slice(roles) }] : [];
  });
const takenIn = (rows: ReturnType<typeof markRows>, column: number): string[] => rows.flatMap(({ keys, marks }) => (marks[column]?.startsWith('sí') ? keys : [])).sort();

describe('the table of what each element takes', () => {
  const COLUMNS: readonly DressRole[] = ['node', 'edge', 'relation', 'shape', 'arrow', 'zone', 'piece', 'link'];
  const rows = markRows(COLUMNS.length, 0);

  test.each(COLUMNS.map((role, i) => [role, i] as const))('%s', (role, i) => {
    expect(takenIn(rows, i)).toEqual([...lookKeys(role)].sort());
  });
});

describe('the table of what an animation and `set` change', () => {
  const COLUMNS: readonly LookRole[] = ['node', 'shape', 'edge', 'relation', 'arrow'];
  const rows = markRows(COLUMNS.length, 1);

  test.each(COLUMNS.map((role, i) => [role, i] as const))('%s', (role, i) => {
    expect(takenIn(rows, i)).toEqual([...setKeys(role)].sort());
    expect(takenIn(rows.filter(({ rest }) => rest[0] === 'de a poco'), i)).toEqual([...frameKeys(role)].sort());
  });

  test('says which ones change at once', () => {
    for (const { keys, rest } of rows) expect(keys.every(isFrameKey), keys.join()).toBe(rest[0] === 'de a poco');
  });
});

describe('the limits and the usual times', () => {
  test.each([
    `| Animaciones y paquetes | ${LOOK_LIMIT} de cada uno por archivo |`,
    `| Puntos de una animación | ${FRAMES_MAX} |`,
    `| Duración de una animación | de ${MOTION_MIN_MS} ms a ${MOTION_MAX_MS / 1000} s |`,
    `| Acciones | ${ACTIONS_MAX} por diagrama, en ${ACTION_LEVELS_MAX} niveles |`,
    `| Tramos de un \`send\` | ${SEND_LEGS_MAX} |`,
    `| Paquetes a la vez en pantalla | ${PACKETS_ON_SCREEN_MAX} |`,
    `| \`count\` y \`times\` | ${REPEAT_MAX} |`,
    `| Una vuelta con acciones | ${SCENE_MAX_MS / 1000} s |`,
    `| Iconos propios | ${ICONS_MAX} por archivo, de ${ICON_BYTES_MAX / 1024} KB cada uno y ${ICONS_BYTES_MAX / 1024} KB en total |`,
    `\`send\`, ${SEND_LEG_MS} ms por tramo; \`play\`, lo que dura su animación; \`set\`, ${SET_MS} ms; \`show\` y \`hide\`, ${SHOW_MS} ms |`,
    `| cuántos paquetes salen y cada cuánto | 1 y ${SEND_EVERY_MS} ms |`,
  ])('%s', (line) => {
    expect(DSL).toContain(line);
  });
});

describe('what an agent reads', () => {
  test.each(['json', 'dsl'] as const)('the %s guide says when to use a style, and with which command', (topic) => {
    const text = guideText(topic);
    expect(text).toContain('dos o más elementos');
    expect(text).toContain('`style_rule`');
  });
});

describe('a colour with transparency, in the two guides', () => {
  test.each(['DSL.md', 'GUIDE.md'])('%s says who takes it', (name) => {
    expect(read('docs', name)).toMatch(/#rrggbbaa[^]*sólidos/);
  });

  test('is not for a text', async () => {
    const text = 'flow right format 2\ncolor velo "#2f6db533"\na "A" [textColor: velo]\n';
    expect(await validateSource(text, 'oak')).not.toEqual([]);
  });
});
