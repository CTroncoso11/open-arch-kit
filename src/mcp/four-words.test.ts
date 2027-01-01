import { describe, expect, it } from 'vitest';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { COMMANDS_NOTE } from '../assist/guide-note.js';
import { commandHelp, commandIndex } from '../assist/command-help.js';
import { diagramRules } from '../assist/prompt.js';
import { loadDoc } from '../doc-text.js';
import { guideAnswer } from '../guide.js';
import { instructions } from './instructions.js';
import { architecturePrompt, flowchartPrompt } from './prompts.js';
import { COMMAND_TOOLS } from './tools-commands.js';

const NEW_COMMANDS = ['value_define', 'template_define', 'transition_define', 'effect_define', 'package_edit'] as const;

describe('the words for agents about format 4', () => {
  it.each([
    ['of this computer', instructions(undefined)],
    ['of the editor online', instructions('http://oak.test')],
    ['of the flowchart prompt', flowchartPrompt('Compra')],
    ['of the architecture prompt', architecturePrompt('/repo')],
    ['of the chapter of the .oak guide', guideAnswer('dsl', 'reuse').text],
  ])('%s teach chains, constants and templates with an example, and name the commands', (_, words) => {
    for (const name of NEW_COMMANDS) expect(words).toContain(name);
    expect(words).toContain('web -> api -> db : reads');
    expect(words).toContain('value version "2.1"');
    expect(words).toContain('template service [tech: nestjs');
    expect(words).toContain('api "API {{version}}" [as: service]');
  });

  it('has the same in the chapter of the JSON guide', () => {
    const words = guideAnswer('json', 'reuse').text;
    for (const said of [...NEW_COMMANDS, '"format": 4', '"values"', '"templates"', '"as": "service"']) expect(words).toContain(said);
  });

  it('gives an example that a strict reading accepts, and that uses all that it defines', () => {
    const example = /```\n([\s\S]*?)```/.exec(guideAnswer('dsl', 'reuse').text)?.[1] ?? '';
    const { data } = loadDoc(example, 'a.oak');
    expect(() => checkDiagram(data)).not.toThrow();
    expect(data).toMatchObject({ format: 4, edges: [{ from: 'web', to: 'api', label: 'reads' }, { from: 'api', to: 'db', label: 'reads' }] });
  });

  it('tells the assistant when to use them, for the two formats', () => {
    expect(diagramRules('oak')).toContain('a -> b -> c : text');
    expect(diagramRules('json')).toContain('"format": 4');
    expect(COMMANDS_NOTE).toContain('`run`');
  });

  it('offers the new commands to the assistant and as tools', () => {
    const help = commandHelp(NEW_COMMANDS);
    for (const name of NEW_COMMANDS) {
      expect(help).toContain(`### ${name}`);
      expect(commandIndex()).toContain(`- ${name}: `);
      expect(COMMAND_TOOLS).toContain(name);
    }
  });
});
