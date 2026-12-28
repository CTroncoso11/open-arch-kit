import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { iconProblem } from '../model/fields.js';
import { COMMAND_NAMES } from '../commands/index.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import { isIconName } from 'oak-format/engine/icons.js';
import { isTech } from 'oak-format/engine/tech.js';
import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { speakIn } from './request-lang.js';

const textsOf = (lang: string): [string, string][] => {
  const folder = new URL(`${lang}/`, import.meta.url);
  return readdirSync(folder).map((file) => [`${lang}/${file}`, readFileSync(fileURLToPath(new URL(file, folder)), 'utf8')]);
};

const MCP = new URL('../mcp/', import.meta.url);
const TOOLS = [
  ...new Set([
    ...COMMAND_NAMES,
    ...readdirSync(MCP).flatMap((file) => [...readFileSync(fileURLToPath(new URL(file, MCP)), 'utf8').matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map(([, name = '']) => name)),
  ]),
];
const long = TOOLS.filter((name) => name.includes('_'));
const oneWord = TOOLS.filter((name) => !name.includes('_'));
/** `use style node` is a line of the text of a diagram, not a tool. */
const NAMED = new RegExp(`\\b(?:${long.join('|')})\\b|\\b(?:usa|use) (?:${oneWord.join('|')})\\b(?! node)`, 'gi');

describe('a person has no tools', () => {
  it('and the names looked for are the ones of the commands and of the server', () => {
    for (const name of ['set_text', 'canvas_edit', 'list_icons', 'diagram_settings', 'raw_set']) expect(long).toContain(name);
    expect(oneWord).toContain('rename');
  });

  it.each(DRAW_LANGS.flatMap(textsOf))('%s does not send them to one', (_file, text) => {
    expect(text.match(NAMED)).toBeNull();
  });

  it.each(DRAW_LANGS)('the examples of icons and technologies exist, in %s', (lang) => {
    speakIn(lang, () => {
      const icons = dslTexts().spec.unknownIcon('x').match(/\b(?:db|user|\w+:[\w-]+)/g) ?? [];
      expect(icons).toHaveLength(5);
      expect(icons.filter((name) => !isIconName(name))).toEqual([]);
      const techs = dslTexts().spec.unknownTech('x').match(/\b(?:postgres|react|\w+\.\w+)/g) ?? [];
      expect(techs).toHaveLength(3);
      expect(techs.filter((key) => !isTech(key))).toEqual([]);
    });
  });

  it.each(DRAW_LANGS)('the editor and the check say the same of an icon, in %s', (lang) => {
    speakIn(lang, () => {
      expect(iconProblem('Bad Icon')).toBe(dslTexts().spec.unknownIcon('Bad Icon'));
      expect(modelTexts().fields.emptyIcon).toContain('db');
    });
  });
});
