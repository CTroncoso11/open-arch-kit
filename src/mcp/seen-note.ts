import { lint } from 'oak-format/engine/visual-lint/lint.js';
import { sizeOf } from '../convert/growth.js';
import { isPagesInput } from '../pages.js';

/** Past this many pieces, the check takes longer than the image that it saves. */
const MAX_PIECES = 1500;
const MAX_LINES = 5;

/**
 * What can be seen wrong in a drawing, measured and told in words: an agent corrects it without asking for an image, which
 * costs the server much more. Empty when nothing stands out. The change is already made, so it never fails.
 */
export async function seenNote(data: unknown): Promise<string> {
  if (isPagesInput(data) || sizeOf(data).pieces > MAX_PIECES) return '';
  try {
    const { findings } = await lint(JSON.stringify(data), { format: 'json' });
    const lines = [...new Set(findings.filter(({ severity, suppressed }) => !suppressed && (severity === 'critical' || severity === 'high')).map(({ message }) => message.replace(/\s*\n\s*/g, ' ')))];
    if (lines.length === 0) return '';
    const more = lines.length > MAX_LINES ? `\n- y ${lines.length - MAX_LINES} más` : '';
    return `\n\nSe ve mal (medido, sin imagen):\n- ${lines.slice(0, MAX_LINES).join('\n- ')}${more}`;
  } catch {
    return '';
  }
}
