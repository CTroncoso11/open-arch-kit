import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPagePlayer } from '../../../scripts/page-player-build.js';
import { PLAYER_FILE } from './embed.js';

describe('assets/page-player.js', () => {
  it('is the one of the sources: run `npx tsx scripts/page-player.ts` when they change', async () => {
    const file = readFileSync(PLAYER_FILE, 'utf8').replaceAll('\r\n', '\n');
    expect((await buildPagePlayer()) === file).toBe(true);
    expect(file).not.toContain('ZodError');
    expect(file.length).toBeLessThan(480 * 1024);
    expect(file).not.toMatch(/<\/script/i);
  });
});
