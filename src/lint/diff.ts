const CONTEXT = 2;

type Line = { mark: ' ' | '-' | '+'; text: string };

/** The longest common run of lines, for the middle that changed. */
function compare(a: readonly string[], b: readonly string[]): Line[] {
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
  }
  const out: Line[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && a[i] === b[j]) out.push({ mark: ' ', text: (j++, a[i++]!) });
    else if (i < a.length && (j === b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) out.push({ mark: '-', text: a[i++]! });
    else out.push({ mark: '+', text: b[j++]! });
  }
  return out;
}

/** The changed lines with some around them, as a person reads a diff; empty when the texts are the same. */
export function diffLines(before: string, after: string): string {
  const [a, b] = [before.split('\n'), after.split('\n')];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const same = (text: string): Line => ({ mark: ' ', text });
  const all = [...a.slice(0, head).map(same), ...compare(a.slice(head, a.length - tail), b.slice(head, b.length - tail)), ...a.slice(a.length - tail).map(same)];
  const out: string[] = [];
  let [oldLine, newLine, last] = [1, 1, -2];
  all.forEach(({ mark, text }, i) => {
    if (all.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((line) => line.mark !== ' ')) {
      if (i !== last + 1) out.push(`@@ -${oldLine} +${newLine} @@`);
      out.push(`${mark}${text.replace(/\r$/, '')}`);
      last = i;
    }
    if (mark !== '+') oldLine++;
    if (mark !== '-') newLine++;
  });
  return out.join('\n');
}
