// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Suggestions } from 'oak-format/engine/analysis/types.js';
import type { Vocab } from '../../api/schemas';
import { jsonSuggestions } from './json-suggestions';

const VOCAB: Vocab = { tech: [{ key: 'kafka', title: 'Kafka', category: 'cola' }], icons: ['server', 'service'], enums: {} };
const offered = (marked: string): Suggestions | undefined => {
  const caret = marked.indexOf('|');
  return jsonSuggestions(marked.slice(0, caret) + marked.slice(caret + 1), caret, VOCAB);
};
const styled = (value: string): string => `{ "type": "flow", "format": 2, "colors": { "marca": "#c33c00" }, "nodes": [{ "id": "a", "fill": ${value} }] }`;

describe('the suggestions of a JSON file', () => {
  it('go in with their closing quote, which is not written twice', () => {
    const closed = offered('{ "tech": "ka|" }');
    expect(closed).toMatchObject({ prefix: 'ka', items: [{ label: 'kafka', insert: 'kafka"' }] });
    const open = offered('{ "tech": "ka|');
    expect((closed?.to ?? 0) - (open?.to ?? 0)).toBe(1);
  });

  it('a colour of the file is shown with its colour', () => {
    expect(offered(styled('"ma|"'))?.items[0]).toMatchObject({ label: 'marca', picture: { kind: 'color', value: '#c33c00' } });
  });

  it('a brand is looked for by its letters', () => {
    expect(offered('{ "icon": "si:wha|" }')).toMatchObject({ brands: 'wha', items: [] });
    expect(offered('{ "icon": "ser|" }')?.brands).toBeUndefined();
  });

  it('says nothing for a word that is finished', () => {
    expect(offered('{ "tech": "kafka|" }')).toBeUndefined();
    expect(offered('{ "title": "ka|" }')).toBeUndefined();
  });
});
