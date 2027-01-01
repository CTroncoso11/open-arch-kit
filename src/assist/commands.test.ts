import { describe, expect, it } from 'vitest';
import { checkCommands, commandCatalogue } from './commands.js';

const lineOf = (name: string): string => commandCatalogue().split('\n').find((line) => line.startsWith(`- ${name}(`)) ?? '';

describe('the commands that the assistant knows', () => {
  it('go each with its arguments, also when they depend on the action', () => {
    expect(commandCatalogue().match(/^- \w+\(\)/gm)).toEqual(['- auto_arrange()']);
    expect(lineOf('motion_define')).toMatch(/^- motion_define\(action: set\|rename\|remove, .*durationMs\?: .*frames\?: /);
    expect(lineOf('packet_define')).toMatch(/action: set_packet\|.*packet\?: object/);
    expect(lineOf('animation_edit')).toContain('action: set|');
  });

  it('are checked before they run', () => {
    const good = { name: 'packet_define', args: { action: 'set_packet', name: 'pedido', packet: {} } };
    expect(checkCommands([good])).toEqual({ calls: [good] });
    expect(checkCommands([{ name: 'motion_define', args: { action: 'nada', name: 'x' } }])).toHaveProperty('problems');
  });
});
