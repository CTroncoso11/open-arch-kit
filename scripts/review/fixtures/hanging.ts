import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReviewCheck } from '../lib.js';

export const check: ReviewCheck = {
  name: 'hanging',
  about: 'It opens a program and never ends.',
  async run(review) {
    const program = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'], { stdio: 'ignore' });
    writeFileSync(join(review.dir, 'pid'), String(program.pid));
    await review.each({
      name: 'loops',
      usual: 3,
      long: 3,
      make: (_, index) => index,
      test: (index) => {
        while (index === 1);
        return undefined;
      },
    });
  },
};
