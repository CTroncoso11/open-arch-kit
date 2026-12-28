import type { Fix } from 'oak-format/engine/analysis/types.js';
import { codePartsTexts } from '../../../../../src/i18n/code-parts.ts';

/** What the button of a fix says. */
export function fixLabel(fix: Fix): string {
  const texts = codePartsTexts();
  switch (fix.kind) {
    case 'use':
      return texts.use(fix.word);
    case 'create':
      return texts.create(texts.made[fix.what], fix.name);
    case 'close':
      return fix.text.trim() === '"' ? texts.closeQuotes : texts.close(fix.text.trim());
    case 'add':
      return texts.add(fix.text.trim());
    case 'remove':
      return texts.remove;
  }
}
