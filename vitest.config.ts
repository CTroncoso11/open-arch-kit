import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/{brand-notice,check-frames-diff}.test.ts', 'scripts/review/*.test.ts', 'cloud/packages/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // A mock of a module of the engine reaches the rest of the engine only when Vitest runs both.
    server: { deps: { inline: ['oak-format'] } },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/fixtures/**'],
      reporter: ['text-summary', 'html'],
      reportsDirectory: 'out/coverage',
    },
  },
});
