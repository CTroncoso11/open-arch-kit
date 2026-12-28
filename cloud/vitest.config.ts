import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.pglite.config.js';

export default mergeConfig(
  base,
  defineConfig({
    test: {
      globalSetup: ['test/postgres-global-setup.ts'],
      hookTimeout: 120_000,
    },
  }),
);
