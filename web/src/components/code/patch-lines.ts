/** Writes in the page only the lines that changed: a long file is not made again with each letter. */
export function patchLines(host: HTMLElement, prev: readonly string[], next: readonly string[]): void {
  if (host.childElementCount !== prev.length) {
    host.innerHTML = next.join('');
    return;
  }
  const max = Math.min(prev.length, next.length);
  let head = 0;
  while (head < max && prev[head] === next[head]) head++;
  let tail = 0;
  while (tail < max - head && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const first = host.children[head];
  const last = host.children[prev.length - tail - 1];
  if (first && last && head <= prev.length - tail - 1) {
    const range = document.createRange();
    range.setStartBefore(first);
    range.setEndAfter(last);
    range.deleteContents();
  }
  if (next.length - tail > head) {
    const tpl = document.createElement('template');
    tpl.innerHTML = next.slice(head, next.length - tail).join('');
    host.insertBefore(tpl.content, host.children[head] ?? null);
  }
}
