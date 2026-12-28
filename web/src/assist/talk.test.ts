// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetTalks, keepTalk, MAX_ASKS, MAX_DOCUMENTS, moveTalks, PAST_LETTERS, pastOf, readTalks, TALK_STORAGE, type Place, type Talked } from './talk';

const asked = (n: number, more: Partial<Talked> = {}): Talked => ({ prompt: `pedido ${n}`, summary: `respuesta ${n}`, ...more });
const at = (file: string, dir = ''): Place => ({ dir, file });
const many = (count: number): Talked[] => Array.from({ length: count }, (_, i) => asked(i));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => void vi.restoreAllMocks());

describe('the conversations that are kept', () => {
  it('stay in this tab, or in this computer when the person wants it, and never in both', () => {
    keepTalk(at('a.oak'), [asked(1)], false);
    expect([localStorage.getItem(TALK_STORAGE), readTalks()]).toEqual([null, [{ ...at('a.oak'), asks: [asked(1)] }]]);
    moveTalks(true);
    expect([sessionStorage.getItem(TALK_STORAGE), readTalks()]).toEqual([null, [{ ...at('a.oak'), asks: [asked(1)] }]]);
    moveTalks(false);
    expect(localStorage.getItem(TALK_STORAGE)).toBeNull();
    expect(readTalks()).toHaveLength(1);
  });

  it('are the last ones of each document, and of the last documents', () => {
    keepTalk(at('a.oak'), many(MAX_ASKS + 5), false);
    expect(readTalks()[0]?.asks.map(({ prompt }) => prompt)).toEqual(many(MAX_ASKS + 5).slice(5).map(({ prompt }) => prompt));
    for (let i = 1; i < MAX_DOCUMENTS; i++) keepTalk(at(`${i}.oak`), [asked(i)], false);
    keepTalk(at('a.oak'), [asked(1)], false);
    keepTalk(at('new.oak'), [asked(1)], false);
    const files = readTalks().map(({ file }) => file);
    expect(files).toHaveLength(MAX_DOCUMENTS);
    expect(files).not.toContain('1.oak');
    expect(files.slice(-2)).toEqual(['a.oak', 'new.oak']);
  });

  it('go away for one document, and leave nothing behind the last one', () => {
    keepTalk(at('a.oak'), [asked(1)], true);
    keepTalk(at('b.oak'), [asked(2)], true);
    keepTalk(at('a.oak'), [], true);
    expect(readTalks().map(({ file }) => file)).toEqual(['b.oak']);
    keepTalk(at('b.oak'), [], true);
    expect(localStorage.getItem(TALK_STORAGE)).toBeNull();
  });

  it('of a file are not those of the file with that name in another folder', () => {
    keepTalk(at('a.oak', '/uno'), [asked(1)], false);
    keepTalk(at('a.oak', '/dos'), [asked(2)], false);
    expect(readTalks()).toEqual([{ ...at('a.oak', '/uno'), asks: [asked(1)] }, { ...at('a.oak', '/dos'), asks: [asked(2)] }]);
  });

  it.each([true, false])('are forgotten where they are kept (in this computer: %s)', (remember) => {
    keepTalk(at('a.oak'), [asked(1)], remember);
    keepTalk(at('b.oak'), [asked(2)], remember);
    forgetTalks(({ file }) => file === 'a.oak');
    expect(readTalks().map(({ file }) => file)).toEqual(['b.oak']);
    expect((remember ? sessionStorage : localStorage).getItem(TALK_STORAGE)).toBeNull();
  });

  it.each(['', '{', '7', '{"a":1}', '[1,null,{"file":3}]'])('are none when what is there is rubbish: %s', (raw) => {
    localStorage.setItem(TALK_STORAGE, raw);
    expect(readTalks()).toEqual([]);
  });

  it('keep what can be read of a list with rubbish in it', () => {
    localStorage.setItem(TALK_STORAGE, JSON.stringify([{ file: 'a.oak', asks: [asked(1), { prompt: 4 }, { ...asked(2), outcome: 'eaten', images: ['x'] }] }, 'x']));
    expect(readTalks()).toEqual([{ ...at('a.oak'), asks: [asked(1), { ...asked(2), outcome: undefined }] }]);
  });

  it('lose the oldest documents when there is no room for all', () => {
    for (const file of ['a.oak', 'b.oak', 'c.oak']) keepTalk(at(file), [asked(1)], false);
    const write = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (value.length > 170) throw new DOMException('', 'QuotaExceededError');
      write.call(this, key, value);
    });
    keepTalk(at('d.oak'), [asked(1)], false);
    expect(readTalks().map(({ file }) => file)).toEqual(['c.oak', 'd.oak']);
  });

  it('are only in memory when the storage is closed', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('', 'SecurityError');
    });
    expect(() => keepTalk(at('a.oak'), [asked(1)], true)).not.toThrow();
    expect(readTalks()).toEqual([]);
  });
});

describe('what a model is told of the requests of before', () => {
  it('says what the person did with each change, the oldest first', () => {
    const past = pastOf([asked(1, { outcome: 'applied' }), asked(2, { outcome: 'discarded' }), asked(3, { outcome: 'offered' }), asked(4)]);
    expect(past.map(({ prompt }) => prompt)).toEqual(['pedido 1', 'pedido 2', 'pedido 3', 'pedido 4']);
    expect(past.map(({ answer }) => /\(The person (.*?)[ :.]*(?:this change|$)/.exec(answer)?.[1])).toEqual(['applied', 'discarded', 'has not applied', undefined]);
    expect(past[3]?.answer).toBe('respuesta 4');
  });

  it('is the last ones that fit, each one cut when it is long', () => {
    const long = Array.from({ length: 6 }, (_, i) => ({ prompt: `${i}`, summary: 'x'.repeat(9000) }));
    const past = pastOf(long);
    expect(past.map(({ prompt }) => prompt)).toEqual(['4', '5']);
    expect(past.reduce((sum, { prompt, answer }) => sum + prompt.length + answer.length, 0)).toBeLessThanOrEqual(PAST_LETTERS);
  });
});
