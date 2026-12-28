import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'packages/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'forks',
    // On Bun, an external zod reaches the tests without its exports.
    server: { deps: { inline: ['zod'] } },
  },
});
