import { describe, expect, it } from 'vitest';
import { readBody } from 'oak-format/engine/model/data/body/read.js';
import type { BodyView } from 'oak-format/engine/model/data/body/types.js';
import { coveredText, hasSecrets, LINE_CHARS, MASK, shownLine, shownTable, TREE_PAGE, treeRows } from './body-view';

const view = (text: string): BodyView => {
  const read = readBody({ format: 'json', text });
  if ('problem' in read) throw new Error(read.problem);
  return read;
};
const closed = { toggled: new Map<string, boolean>(), limits: new Map<string, number>(), revealed: false };

describe('private values', () => {
  const read = view('[{"id":1,"token":{"a":"s3cr3t"},"datos":{"clave":"k9"}}]');

  it('are covered in the text and in what is copied', () => {
    expect(hasSecrets(read.tokens)).toBe(true);
    expect(coveredText(read.tokens)).not.toMatch(/s3cr3t|k9/);
  });

  it('are covered in the table until the person asks', () => {
    if (!read.table) throw new Error('no table');
    expect(JSON.stringify(shownTable(read.table, read.tree, false))).not.toMatch(/s3cr3t|k9/);
    expect(shownTable(read.table, read.tree, true).rows[0]).toEqual(['1', '{"a":"s3cr3t"}', '{"clave":"k9"}']);
  });

  it('cannot be opened in the tree while covered', () => {
    const rows = treeRows(read.tree, { ...closed, toggled: new Map([['0/0/1', true]]) });
    expect(rows.find((row) => row.node.key === 'token')?.expandable).toBe(false);
    expect(rows.some((row) => row.node.value === 's3cr3t')).toBe(false);
  });

  it('are one mask in a line', () => {
    expect(shownLine([{ text: '"x"', kind: 'string', private: true }], false).segments).toEqual([{ text: MASK, kind: 'string', secret: true }]);
  });
});

describe('long bodies', () => {
  it('cut a line that is too long', () => {
    const line = shownLine([{ text: 'x'.repeat(LINE_CHARS + 5), kind: 'plain' }], false);
    expect([line.cut, line.segments[0]?.text.length]).toEqual([true, LINE_CHARS]);
  });

  it('list the first children of a node and how many are left', () => {
    const rows = treeRows(view(JSON.stringify(Array.from({ length: TREE_PAGE + 7 }, (_, i) => i))).tree, closed);
    expect([rows.length, rows.at(-1)?.rest]).toEqual([TREE_PAGE + 2, 7]);
  });
});
