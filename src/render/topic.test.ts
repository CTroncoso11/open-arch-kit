import { describe, expect, it } from 'vitest';
import { murmur2 } from 'oak-format/engine/model/data/topic/index.js';
import { exportMermaid } from '../convert/to-mermaid/index.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { TopicSpecSchema, type TopicSpec } from 'oak-format/engine/specs/topic.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { keyColors, markX, stillMoment, topicLayout, topicTimeline } from 'oak-format/engine/render/topic-layout.js';

const WORDS = { producer: 'Productor', group: 'Grupo' };
const specOf = (more: object): TopicSpec => TopicSpecSchema.parse({ type: 'topic', format: 3, id: 'p', ...more });
const layoutOf = (spec: TopicSpec) => topicLayout(spec, WORDS);
const draw = async (more: object): Promise<string> => (await renderDiagram(readDiagram({ type: 'topic', format: 3, id: 'p', ...more }).spec)).svg;
const many = (count: number, key?: string): object[] => Array.from({ length: count }, (_, i) => ({ ...(key === undefined ? {} : { key }), label: `e${i}` }));

describe('the colours of the keys', () => {
  it('do not change when more events arrive', () => {
    const events = ['Ana', 'Beto', 'Caro', 'Dani', 'Eva', 'Fer'].map((key) => ({ key }));
    const all = keyColors(events);
    for (let n = 1; n < events.length; n++) for (const [key, color] of keyColors(events.slice(0, n))) expect(all.get(key)).toBe(color);
    expect(new Set(all.values()).size).toBe(events.length);
    expect(all.get('Ana')).toBe((murmur2('Ana') >>> 0) % 8);
  });

  it('are shared only when there are more keys than colours', () => {
    const colors = keyColors(Array.from({ length: 30 }, (_, i) => ({ key: `k${i}` })));
    expect(colors.size).toBe(30);
    expect(new Set(colors.values()).size).toBe(8);
    expect(keyColors([{ key: '__proto__' }, {}, { key: 'constructor' }]).size).toBe(2);
  });
});

describe('the places of a topic', () => {
  it('shows the end of a long log, and how many are before', () => {
    const { lanes, width } = layoutOf(specOf({ partitions: 12, events: many(200, 'Ana'), groups: [{ id: 'g' }] }));
    const [full] = lanes.filter(({ events }) => events.length > 0);
    expect(full?.hidden).toBeGreaterThan(0);
    expect((full?.cards.length ?? 0) + (full?.hidden ?? 0)).toBe(200);
    expect(full?.cards.at(-1)?.event.offset).toBe(199);
    expect(width).toBeLessThanOrEqual(900);
  });

  it('never puts one card over another, nor out of its lane', () => {
    const { lanes } = layoutOf(specOf({ partitions: 3, events: many(100), groups: [{ id: 'un-grupo-con-un-nombre-muy-largo-que-no-cabe' }] }));
    for (const { cards, box } of lanes) {
      cards.forEach((card, i) => {
        const next = cards[i + 1];
        expect(card.box.x + card.box.width).toBeLessThan(next?.box.x ?? box.x + box.width);
      });
    }
  });

  it('puts the mark before the next event, with gaps in the offsets too', () => {
    const [lane] = layoutOf(specOf({ events: [{ label: 'a', offset: 2 }, { label: 'b', offset: 9 }], groups: [{ id: 'g' }] })).lanes;
    if (!lane) throw new Error('no lane');
    const [a, b] = lane.cards.map(({ box }) => box.x - 1);
    expect([0, 2, 3, 9].map((committed) => markX(lane, committed))).toEqual([a, a, b, b]);
    expect(markX(lane, 10)).toBeGreaterThan(b ?? 0);
  });

  it('has room for a topic without events or groups', () => {
    const { width, height, table } = layoutOf(specOf({ partitions: 1 }));
    expect(width).toBeGreaterThan(300);
    expect(height).toBeGreaterThan(80);
    expect(table).toBeUndefined();
  });
});

describe('the still moment of a group', () => {
  const at = (more: object, group = 0) => {
    const spec = specOf(more);
    return stillMoment(spec, topicTimeline(spec, layoutOf(spec).placed), group);
  };

  it('is the written one, or a little after the last event', () => {
    const events = many(4, 'Ana');
    expect(at({ events, groups: [{ id: 'g', committed: [1] }] })).toMatchObject({ committed: [1], lag: 3, isOff: false });
    expect(at({ events, groups: [{ id: 'g' }] })).toMatchObject({ committed: [4], lag: 0, isOff: false });
    expect(at({ events, groups: [{ id: 'g', stopMs: 0 }] })).toMatchObject({ committed: [0], lag: 4, isOff: true });
    expect(at({ events, groups: [{ id: '__proto__' }, { id: 'constructor', stopMs: 0 }] }, 1)).toMatchObject({ lag: 4 });
  });
});

describe('the drawing of a topic', () => {
  it('writes the offsets, the lag and what is not shown', async () => {
    const svg = await draw({ title: 'x', partitions: 1, keyName: 'cliente', events: many(40, 'Ana'), groups: [{ id: 'g', title: 'Correo', committed: [38] }, { id: 'h', stopMs: 0 }] });
    expect(svg).toContain('data-oak="topic"');
    for (const word of ['clave: cliente', '2 atrás', 'apagado, 40 atrás', '… ', ' más', '>39<', 'data-id="events.39"', 'data-id="groups.0.p0"']) expect(svg).toContain(word);
    expect(svg).not.toContain('data-id="events.0"');
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it('speaks the language of the diagram', async () => {
    const svg = await draw({ lang: 'en', events: many(1), groups: [{ id: 'g' }] });
    expect(svg).toContain('up to date');
    expect(svg).toContain('Producer');
  });

  it('escapes everything that comes from the file', async () => {
    const bad = '"><script>alert(1)</script>&';
    const svg = await draw({ keyName: bad, events: [{ key: bad, label: bad }, { label: bad }], groups: [{ id: 'g', title: bad }] });
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('"><s');
  });

  it('is drawn when it has nothing yet', async () => {
    expect(await draw({})).toContain('Productor');
  });

  it('has no form in Mermaid, and says so', () => {
    expect(exportMermaid(specOf({ events: many(1) }))).toMatchObject({ text: '', losses: [expect.stringContaining('topic')] });
  });
});
