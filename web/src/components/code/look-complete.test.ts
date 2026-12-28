import { describe, expect, it } from 'vitest';
import { CHART_KINDS } from 'oak-format/engine/dsl/vocab.js';
import {
  BODY_FORMATS,
  COLUMN_TYPES,
  COUNT_WITHS,
  HTTP_METHODS,
  METER_KINDS,
  PACKET_OPENS,
  TAP_HINTS,
  WRITE_PARTS,
  WRITE_WITHS,
} from 'oak-format/engine/model/data/types.js';
import { QUERY_SORTS } from 'oak-format/engine/model/data/query-rules.js';
import { lookCompletion } from './look-complete';

/** What is offered where the bar is. */
const offered = (marked: string): string[] | undefined => {
  const caret = marked.indexOf('|');
  return lookCompletion(marked.slice(0, caret) + marked.slice(caret + 1), caret)?.items.map((it) => it.value);
};

describe('names of a look in JSON', () => {
  const json = (node: string): string => `{\n  "type": "flow",\n  "format": 2,\n  "colors": { "marca": "#c33c00" },\n  "styles": { ".critico": { "order": 1 }, ".urgente": { "order": 2 } },\n  "nodes": [{ "id": "a", ${node} }],\n  "edges": []\n}\n`;

  it('offers classes and colours, also while the text is not closed', () => {
    expect(offered(json('"class": "|"'))).toEqual(['critico', 'urgente']);
    expect(offered(json('"class": ["critico", "|"]'))).toEqual(['urgente']);
    expect(offered(json('"class": "cr|'))).toEqual(['critico']);
    expect(offered(json('"stroke": "ma|"'))).toEqual(['marca']);
    expect(offered(json('"label": "ma|"'))).toBeUndefined();
  });

  it('offers what an action names', () => {
    const doc = (action: string): string => `{"type": "flow", "format": 2, "packets": {"pedido": {}}, "motions": {"latido": {"durationMs": 600, "frames": [{"at": 0}]}}, "icons": {"caja": "<svg/>"}, "nodes": [{"id": "app"}, {"id": "api", "icon": "${action.startsWith('own') ? action : ''}"}], "animate": {"steps": [{"actions": [{${action.startsWith('own') ? '' : action}}]}]}}`;
    expect(offered(doc('"do": "s|"'))).toEqual(['send', 'set', 'show']);
    expect(offered(doc('"packet": "|"'))).toEqual(['pedido']);
    expect(offered(doc('"motion": "|"'))).toEqual(['latido']);
    expect(offered(doc('"path": ["app", "|"]'))).toEqual(['app', 'api']);
    expect(offered(doc('"on": "ap|"'))).toEqual(['app', 'api']);
    expect(offered(doc('"look": {"fill": "te|"}'))).toEqual(['teal']);
    expect(offered(doc('own:|'))).toEqual(['own:caja']);
  });
});

describe('format 3 in JSON', () => {
  it('offers format 3 fields in JSON', () => {
    const doc = (body: string, head = '"type": "architecture", "format": 3'): string => `{ "format": 3, ${head}, "datasets": { "pedidos": { "columns": [{ "name": "id", "type": "number" }, { "name": "estado", "type": "text" }], "rows": [] } }, "bodies": { "compra": { "format": "json", "text": "{}" } }, "nodes": [{ "id": "api", "title": "API" }], ${body} }`;
    const dataset = `{ "format": 3, "type": "architecture", "datasets": { "pedidos": { "title": "P", "columns": [{ "name": "id", "type": "|" }], "rows": [] } } }`;
    expect(offered(dataset)).toEqual([...COLUMN_TYPES]);
    const body = `{ "format": 3, "type": "architecture", "bodies": { "compra": { "format": "|", "text": "{}" } } }`;
    expect(offered(body)).toEqual([...BODY_FORMATS]);
    expect(offered(doc('"table": "|"'))).toEqual(['pedidos']);
    expect(offered(doc('"body": "|"'))).toEqual(['compra']);
    expect(offered(doc('"meterAs": "|"'))).toEqual([...METER_KINDS]);
    expect(offered(doc('"endpoints": [{ "id": "crear", "method": "|", "path": "/" }]'))).toEqual([...HTTP_METHODS]);
    expect(offered(doc('"packets": { "p": { "open": "|" } }'))).toEqual([...PACKET_OPENS]);
    expect(offered(doc('"taps": [{ "on": "ap|", "actions": [{ "do": "camera" }] }]'))).toEqual(['api']);
    expect(offered(doc('"taps": [{ "on": "api", "hint": "|" , "actions": [{ "do": "camera" }] }]'))).toEqual([...TAP_HINTS]);
    expect(offered(doc('"taps": [{ "on": "api", "actions": [{ "do": "count", "on": "api", "from": 0, "to": 1, "with": "|" }] }]'))).toEqual([...COUNT_WITHS]);
    expect(offered(doc('"taps": [{ "on": "api", "actions": [{ "do": "write", "on": "api", "text": "x", "with": "|" }] }]'))).toEqual([...WRITE_WITHS]);
    expect(offered(doc('"taps": [{ "on": "api", "actions": [{ "do": "write", "on": "api", "text": "x", "part": "|" }] }]'))).toEqual([...WRITE_PARTS]);
    expect(offered(doc('"taps": [{ "on": "api", "actions": [{ "do": "insert", "data": "|", "row": [] }] }]'))).toEqual(['pedidos']);
    expect(offered(doc('"packets": { "pedido": {} }, "taps": [{ "on": "api", "actions": [{ "do": "data", "packet": "|" }] }]'))).toEqual(['pedido']);
    const scenario = (steps: string): string => doc(`"scenarios": [{ "id": "a", "data": { "stock": 3 }, "seen": { "stock": { "on": "api" } }, "steps": [${steps}] }, { "id": "b", "data": { "total": 1 }, "steps": [] }]`);
    const value = '{ "actions": [{ "do": "value", "data": "|", "to": 1 }] }';
    expect(offered(scenario(value))).toEqual(['stock']);
    expect(offered(scenario('').replace('"on": "api"', '"on": "ap|"'))).toEqual(['api']);
    expect(offered(`${scenario('').slice(0, -1)}, "taps": [${value.replace('{', '{ "on": "api",')}] }`)).toEqual(['stock', 'total']);
    expect(offered(`${scenario('').slice(0, -1)}, "animate": { "steps": [${value}] } }`)).toBeUndefined();
    expect(offered(`{ "format": 3, "type": "architecture", "datasets": { "pedidos": { "columns": [{ "name": "id", "type": "number" }, { "name": "estado", "type": "text" }], "rows": [] } }, "nodes": [], "edges": [], "shapes": [{ "id": "v", "kind": "chart", "chart": "|", "data": { "from": "pedidos" }, "x": 0, "y": 0 }] }`)).toEqual([...CHART_KINDS]);
    expect(offered(`{ "format": 3, "type": "architecture", "datasets": { "pedidos": { "columns": [{ "name": "id", "type": "number" }, { "name": "estado", "type": "text" }], "rows": [] } }, "nodes": [], "edges": [], "data": { "from": "pedidos", "by": "|" } }`)).toEqual(['id', 'estado']);
    expect(offered(`{ "format": 3, "type": "architecture", "datasets": { "pedidos": { "columns": [{ "name": "id", "type": "number" }, { "name": "estado", "type": "text" }], "rows": [] } }, "nodes": [], "edges": [], "data": { "from": "pedidos", "sort": "|" } }`)).toEqual([...QUERY_SORTS]);
  });
});
