// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CHART_KINDS } from 'oak-format/engine/dsl/vocab.js';
import {
  BODY_FORMATS,
  COLUMN_TYPES,
  COUNT_WITHS,
  HTTP_METHODS,
  PACKET_OPENS,
  TAP_HINTS,
  WRITE_PARTS,
  WRITE_WITHS,
} from 'oak-format/engine/model/data/types.js';
import { QUERY_SORTS } from 'oak-format/engine/model/data/query-rules.js';
import { SHOW_WITHS } from 'oak-format/engine/model/kinds.js';
import { EMPTY_VOCAB } from '../../test/setup-dom';
import { completionContext, completionItems } from './autocomplete';

function caret(marked: string): [string, number] {
  const at = marked.indexOf('|');
  return [marked.slice(0, at) + marked.slice(at + 1), at];
}

function values(marked: string): string[] {
  const [text, at] = caret(marked);
  const ctx = completionContext(text, at, at);
  if (!ctx) return [];
  return completionItems(ctx, EMPTY_VOCAB).map((item) => item.value);
}

describe('JSON field suggestions of format 3', () => {
  it('offers the enums of the new fields and of the column type', () => {
    expect(values('{"hint": "|"}')).toEqual([...TAP_HINTS]);
    expect(values('{"meterAs": "di|"}')).toEqual(['dial']);
    expect(values('{"open": "|"}')).toEqual([...PACKET_OPENS]);
    expect(values('{"sort": "|"}')).toEqual([...QUERY_SORTS]);
    expect(values('{"part": "|"}')).toEqual([...WRITE_PARTS]);
    expect(values('{"chart": "|"}')).toEqual([...CHART_KINDS]);
    expect(values('{"method": "|"}')).toEqual([...HTTP_METHODS]);
    expect(values('{"format": "|"}')).toEqual([...BODY_FORMATS]);
    expect(values('{"with": "|"}')).toEqual(expect.arrayContaining([...SHOW_WITHS, ...WRITE_WITHS, ...COUNT_WITHS]));
    expect(HTTP_METHODS).toContain('GRPC');
  });

  it('knows a column type inside columns', () => {
    expect(values('{\n  "columns": [\n    { "type": "|" }\n  ]\n}')).toEqual([...COLUMN_TYPES]);
  });
});
