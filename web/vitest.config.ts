import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import app from './vite.config.ts';

/** One builds the app and the other changes the address of the page: a context cannot do that, so they get a process. */
const NEED_A_PROCESS = ['src/components/code/chunks.test.ts', 'src/components/canvas/CanvasOverlays.test.tsx'];

export default mergeConfig(
  app,
  defineConfig({
    test: {
      setupFiles: ['src/spec/codec.setup.ts'],
      css: { include: [/assets[/\\].*\.css\?raw$/] },
      testTimeout: 20_000,
      // A mock of a module of the engine reaches the rest of the engine only when Vitest runs both.
      server: { deps: { inline: ['oak-format'] } },
      projects: [
        // Each file has its own page and its own modules, but not its own process: that took more time than the tests.
        { extends: true, test: { name: 'context', pool: 'vmForks', exclude: [...configDefaults.exclude, ...NEED_A_PROCESS] } },
        { extends: true, test: { name: 'process', pool: 'forks', include: NEED_A_PROCESS } },
      ],
    },
  }),
);
