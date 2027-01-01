import { DIAGRAM_TYPES } from 'oak-format/engine/dsl/vocab.js';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { commandGroups, commandHelp, commandIndex, commandsHelp, offeredCommands } from './command-help.js';

const lines = (text: string): string[] => text.split('\n').filter((line) => line.startsWith('- '));
const namesOf = (text: string): string[] => lines(text).map((line) => line.slice(2, line.indexOf(':')));

describe('the index of the commands', () => {
  const index = commandIndex();

  test('has each offered command once, in a named group', () => {
    expect(namesOf(index).sort()).toEqual(offeredCommands().map(({ name }) => name).sort());
    expect(index).not.toContain('## Otros');
    for (const hidden of ['replace', 'paste', 'raw_set']) expect(namesOf(index)).not.toContain(hidden);
  });

  test('is small', () => {
    expect(index.length).toBeLessThan(7000);
    for (const line of lines(index)) expect(line.length, line).toBeLessThanOrEqual(110);
  });

  test('gives only what works on a type', () => {
    const flow = namesOf(commandIndex('flow'));
    expect(flow).toContain('add_node');
    expect(flow).toContain('align');
    expect(flow).not.toContain('chart_edit');
    expect(flow).not.toContain('relation_key');
    expect(namesOf(commandIndex('er'))).toContain('relation_key');
    for (const type of DIAGRAM_TYPES) expect(namesOf(commandIndex(type)).length, type).toBeGreaterThan(20);
  });
});

describe('the help of a command', () => {
  test('gives the description and the schema of its arguments with their help', () => {
    const help = commandHelp(['move']);
    expect(help).toContain('### move');
    expect(help).toContain(offeredCommands().find(({ name }) => name === 'move')?.description);
    expect(help).toContain('"required"');
    expect(help).toContain('"description"');
    expect(help).not.toContain('$schema');
  });

  test('gives the arguments of each action of a union', () => {
    const help = commandHelp(['packet_define']);
    expect(help).toContain('- set_packet {name, packet, level?}');
    expect(help).toContain('- remove_icon {name, level?, force?}');
    expect(help).toContain('[file]');
  });

  test.each(offeredCommands().map((command) => [command.name, command] as const))('%s has help for all its arguments', (name, command) => {
    const help = commandHelp([name]);
    expect(help).toContain(`### ${name}`);
    const options = command.args instanceof z.ZodObject ? [command.args] : command.args.options;
    for (const option of options) {
      const { properties = {} } = z.toJSONSchema(option, { unrepresentable: 'any', io: 'input' });
      for (const key of Object.keys(properties)) expect(help, key).toContain(key);
    }
  });

  test('says which names are alike', () => {
    expect(commandHelp(['add_edge'])).toMatch(/There is no command "add_edge".*add_node/);
    expect(commandHelp(['conect'])).toContain('connect');
    expect(commandHelp(['raw_set'])).toContain('There is no command "raw_set"');
  });

  test('is data for who reads data: the schema, the actions and the names that are not commands', () => {
    const { commands, unknown } = commandsHelp(['align', 'packet_define', 'conect']);
    expect(commands.map(({ name }) => name)).toEqual(['align', 'packet_define']);
    expect(commands[0]).toMatchObject({ arguments: { properties: { mode: {} } } });
    expect(commands[1]).toMatchObject({ wholeFile: true, actions: { set_packet: ['name', 'packet', 'level?'] } });
    expect(unknown).toEqual([{ name: 'conect', alike: expect.arrayContaining(['connect']) }]);
    expect(commandGroups('er').flatMap((group) => group.commands.map(({ name }) => name))).toContain('relation_key');
  });

  test('answers several at once, each one once', () => {
    const help = commandHelp(['lock', 'order', 'lock']);
    expect(help.match(/^### /gm)).toHaveLength(2);
  });
});
