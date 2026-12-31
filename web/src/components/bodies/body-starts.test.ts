import { describe, expect, it } from 'vitest';
import { formatOp } from './change-format';
import { bodyStarts } from './commands';

describe('the first text of a body', () => {
  it('is in the language of the editor', () => {
    expect(bodyStarts('en').sql).toBe('SELECT * FROM orders;');
    expect(bodyStarts('es').sql).toBe('SELECT * FROM pedidos;');
  });

  it.each(['es', 'en'] as const)('that nobody wrote, made in %s, starts again in the new format', (lang) => {
    expect(formatOp({ format: 'xml', text: bodyStarts(lang).xml }, 'sql')).toEqual({ action: 'set', format: 'sql', text: bodyStarts().sql });
  });
});
