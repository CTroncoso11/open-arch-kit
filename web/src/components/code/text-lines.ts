/** Where each line of a text starts. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let nl = text.indexOf('\n'); nl >= 0; nl = text.indexOf('\n', nl + 1)) starts.push(nl + 1);
  return starts;
}

/** The line of an offset, from 1. */
export function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] ?? 0) <= offset) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

/** The offset of a place whose line and column start at 1. */
export function offsetOf(starts: readonly number[], length: number, line: number, col: number): number {
  return Math.min(length, (starts[line - 1] ?? length) + Math.max(0, col - 1));
}

/** The line that holds an offset: where it starts and what it says. */
export function lineTextAt(text: string, offset: number): { start: number; line: string } {
  const start = offset > 0 ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
  const end = text.indexOf('\n', offset);
  return { start, line: text.slice(start, end < 0 ? text.length : end) };
}
