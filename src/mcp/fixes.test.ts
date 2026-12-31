import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { SourceError } from '../source.js';
import { fixNote, insteadNote } from './fixes.js';
import { PanelRefusal } from './panel-refusal.js';

const zod = (...paths: (string | number)[][]): ZodError => new ZodError(paths.map((path) => ({ code: 'custom', path, message: 'mal' })));

const RUN = '\nLos comandos corren en canvas_edit o cloud_edit_doc: {op: "command", name, args, page?}. command_help {names} da sus argumentos.';

describe('insteadNote', () => {
  it('names the tools that do what was refused, and nothing without them', () => {
    expect(insteadNote(['canvas_edit {op: set}'])).toBe('\n\nCómo arreglarlo:\n- Usa canvas_edit {op: set}.');
    expect(insteadNote()).toBe('');
  });

  it('says how to run a command, which is not a tool for most agents', () => {
    expect(insteadNote(['part_rename', 'canvas_edit {op: set}'])).toBe(`\n\nCómo arreglarlo:\n- Usa part_rename.\n- Usa canvas_edit {op: set}.${RUN}`);
  });
});

describe('fixNote', () => {
  it.each<[string, (string | number)[], RegExp]>([
    ['the packet of a send', ['animate', 'steps', 0, 'actions', 1, 'packet'], /packet_define.*packet <nombre>/],
    ['the packet that a connection carries', ['edges', 0, 'carry'], /packet_define/],
    ['the animation of a play', ['pages', 1, 'diagram', 'animate', 'steps', 0, 'actions', 0, 'then', 0, 'motion'], /motion_define.*motion <nombre>/],
    ['the animation of a box', ['nodes', 0, 'motion'], /motion_define/],
    ['the pieces of an action', ['animate', 'steps', 0, 'actions', 0, 'on', 0], /connect/],
    ['the way of a send', ['animate', 'steps', 0, 'actions', 0, 'path'], /connect/],
    ['what set changes', ['animate', 'steps', 0, 'actions', 0, 'look', 'scale'], /caja: scale.*conexión: opacity, color, weight, dash, line.*grupo: scale.*fill, stroke/],
    ['a class', ['nodes', 0, 'class'], /style_rule/],
    ['one of several classes', ['nodes', 0, 'class', 1], /style_rule/],
    ['a colour', ['zones', 0, 'nodes', 1, 'fill'], /set_color/],
    ['an icon', ['nodes', 0, 'icon'], /find_icons_for.*own:<nombre>/],
    ['the table of a box', ['zones', 0, 'nodes', 1, 'table'], /dataset_edit/],
    ['the table of a chart', ['shapes', 0, 'data', 'from'], /dataset_edit/],
    ['the table of an action', ['scenarios', 0, 'steps', 0, 'actions', 1, 'data'], /dataset_edit/],
    ['the datum of an action', ['scenarios', 0, 'steps', 0, 'actions', 1, 'data'], /value.*scenario_edit/],
    ['where a datum is seen', ['scenarios', 0, 'seen', 'stock', 'on'], /scenario_edit/],
    ['a body', ['edges', 0, 'body'], /body_edit/],
    ['a technology', ['nodes', 0, 'tech'], /list_tech/],
  ])('says how to fix %s', (_name, path, fix) => {
    expect(fixNote(zod(path))).toMatch(fix);
    expect(fixNote(zod(path)).replace(RUN, '')).toMatch(/^\n\nCómo arreglarlo:\n- [^\n]+$/);
  });

  it('reads the paths of a text with lines, and says each fix once', () => {
    const at = { line: 3, col: 1, endCol: 2, message: 'mal' };
    const note = fixNote(new SourceError('a.oak', [{ ...at, path: 'edges.0.carry' }, { ...at, path: 'animate.steps.0.actions.0.packet' }, { ...at, path: 'nodes.0.class' }]));
    expect(note.match(/^- /gm)).toHaveLength(2);
  });

  it('says both what set changes and which colours there are when the field is a colour', () => {
    expect(fixNote(zod(['animate', 'steps', 0, 'actions', 0, 'look', 'fill'])).match(/^- (?:Lo que set|Color)/gm)).toHaveLength(2);
  });

  it('tells the colours with transparency too', () => {
    expect(fixNote(zod(['nodes', 0, 'fill']))).toContain('#rrggbbaa');
  });

  it('knows the paths of what the panel refused', () => {
    expect(fixNote(new PanelRefusal('L3:1 mal', [{ path: 'nodes.0.class' }]))).toMatch(/style_rule/);
  });

  it('says nothing for other mistakes', () => {
    expect(fixNote(zod(['nodes', 0, 'id'], ['edges', 0, 'to'], ['scenarios', 0, 'data'], ['animate', 'steps', 0, 'actions', 0, 'count'], []))).toBe('');
    expect(fixNote(new Error('nodes.0.class'))).toBe('');
    expect(fixNote('x')).toBe('');
  });
});
