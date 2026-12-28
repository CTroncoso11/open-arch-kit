/* The blocks of `package` of a .oak file: their first line and the lines under it, which go more to the right. */

export interface PackageBlock {
  name: string;
  /** Line of its header, from 0. */
  start: number;
  /** The first line after it, from 0. */
  end: number;
}

const HEADER = /^package\s+(\S+)/;
const INSIDE = /^[ \t]+\S/;

export function packageBlocks(lines: readonly string[]): PackageBlock[] {
  const blocks: PackageBlock[] = [];
  lines.forEach((line, i) => {
    const name = HEADER.exec(line)?.[1];
    const last = blocks.at(-1);
    if (name !== undefined) blocks.push({ name, start: i, end: i + 1 });
    // The blank lines between two lines of a block are of the block.
    else if (last && INSIDE.test(line) && lines.slice(last.end, i).every((between) => between.trim() === '')) last.end = i + 1;
  });
  return blocks;
}

export interface FoldedRow {
  /** The line of the text, from 0. */
  line: number;
  /** The block that starts here. */
  block?: PackageBlock;
}

/** The lines in sight: of the blocks that are not open, only the first one. */
export function foldedRows(count: number, blocks: readonly PackageBlock[], open: ReadonlySet<string>): FoldedRow[] {
  const rows: FoldedRow[] = [];
  for (let line = 0; line < count; line++) {
    const block = blocks.find(({ start }) => start === line);
    rows.push({ line, ...(block ? { block } : {}) });
    if (block && !open.has(block.name)) line = block.end - 1;
  }
  return rows;
}
