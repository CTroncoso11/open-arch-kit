import { describe, expect, it } from 'vitest';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { LOCAL_ICONS } from 'oak-format/engine/icons.js';
import { TECH } from 'oak-format/engine/tech.js';
import { guideText } from '../guide.js';
import { depsOf, FLOW_OAK, inputOf, lastTurn, listener, PNG, says, scripted, turnText } from '../test-utils/assist-chat.js';
import type { AskInput, AssistResult } from './ask.js';
import type { ChatReply, ChatRequest } from './chat.js';
import { converse, MAX_REPAIRS, needsOf } from './converse.js';
import { WorkingCopy } from './copy.js';
import { AssistError } from './errors.js';
import { chapterOf, guideBook } from './guide-book.js';

const BOOK = guideBook('oak', guideText('dsl'));
const chapter = (id: string): string => chapterOf(BOOK, id)?.text ?? 'missing';

const FIXED = `${FLOW_OAK}c "C"\n`;
const BROKEN = FLOW_OAK.replace('a -> b', 'a -> fantasma');
const file = (text: string, words = ''): ChatReply => says(`\`\`\`oak\n${text}\`\`\`\n${words}`);
const commands = (calls: string, words = ''): ChatReply => says(`\`\`\`commands\n${calls}\n\`\`\`\n${words}`);

async function talked(lines: Parameters<typeof scripted>, over: Partial<AskInput> = {}): Promise<{ result: AssistResult; asked: ChatRequest[] }> {
  const { chat, asked } = scripted(...lines);
  return { result: await converse(inputOf(over), depsOf(chat), { onEvent: () => {} }), asked };
}

describe('a model without tools', () => {
  it('answers with the whole new file', async () => {
    const { result, asked } = await talked([file(FIXED, 'Agregué C.')], { selection: ['a'], past: [{ prompt: 'Antes', answer: 'Hecho antes.' }] });
    expect(result).toEqual({ text: FIXED, summary: 'Agregué C.', changed: true, errors: [], end: 'done', usage: expect.objectContaining({ output: 10 }) });
    expect(asked[0]?.turns.map(turnText).slice(0, 2)).toEqual(['Antes', 'Hecho antes.']);
    expect(turnText(lastTurn(asked[0]))).toContain('chosen: a');
    expect(asked[0]?.tools).toEqual([]);
  });

  it('or with commands, which run here: the result is the new text', async () => {
    const { result } = await talked([commands('[{"name":"set_text","args":{"id":"a","text":"Uno"}},{"name":"delete","args":{"ids":["b"]}}]', 'Listo.')]);
    expect(result).toMatchObject({ changed: true, errors: [], summary: 'Listo.', text: expect.stringContaining('a "Uno"') });
    expect(result.text).not.toContain('b "B"');
    expect(result).not.toHaveProperty('commands');
  });

  it('gets a refused command back with its reason, and starts again from the file', async () => {
    const { result, asked } = await talked([
      commands('[{"name":"set_text","args":{"id":"a","text":"No queda"}},{"name":"delete","args":{"ids":["fantasma"]}}]', 'Quité B.'),
      commands('[{"name":"delete","args":{"ids":["b"]}}]', 'Ahora sí.'),
    ]);
    expect(turnText(lastTurn(asked[1]))).toMatch(/no se aplicó.*#2 delete: .*fantasma/s);
    expect(result).toMatchObject({ changed: true, errors: [], summary: 'Quité B.' });
    expect(result.text).toContain('a "A"');
  });

  it('gets the problems of its file back, with their fixes', async () => {
    const { result, asked } = await talked([file(BROKEN, 'Agregué C.'), file(FIXED, 'Quité una referencia.')]);
    expect(asked[1]?.turns.map(({ role }) => role)).toEqual(['user', 'assistant', 'user']);
    expect(turnText(lastTurn(asked[1]))).toMatch(/line 4:.*fantasma.*create "fantasma"/s);
    expect(result).toMatchObject({ text: FIXED, summary: 'Agregué C.', errors: [] });
  });

  it('stops after the last repair, or when it says the same again', async () => {
    let n = 0;
    const always = scripted(() => file(BROKEN.replace('fantasma', `ghost${++n}`)));
    const result = await converse(inputOf(), depsOf(always.chat), { onEvent: () => {} });
    expect(n).toBe(1 + MAX_REPAIRS);
    expect(result).toMatchObject({ changed: true, text: expect.stringContaining('ghost4'), summary: serverTexts().assist.changesReady });
    expect(result.errors).toHaveLength(1);
    const same = await talked([file(BROKEN)]);
    expect(same.asked).toHaveLength(2);
  });

  it('a change that nobody understands is told to the person without its commands', async () => {
    const { result, asked } = await talked([commands('[{"name":"explota","args":{}}]', 'x')]);
    expect(result).toMatchObject({ text: FLOW_OAK, errors: [{ message: serverTexts().assist.notUnderstood }] });
    expect(turnText(lastTurn(asked[1]))).toContain('#1 explota: no existe ese comando');
    langFrom(() => 'en');
    try {
      expect((await talked([commands('not json')])).result.errors[0]?.message).toBe('The assistant proposed a change that Oak does not understand. Ask in another way.');
    } finally {
      langFrom(() => 'es');
    }
  });

  it('answers a question, and the same file is no change', async () => {
    expect((await talked([says('Son dos pasos.')])).result).toMatchObject({ text: FLOW_OAK, summary: 'Son dos pasos.', changed: false });
    expect((await talked([file(FLOW_OAK, 'Queda igual.')])).result).toMatchObject({ summary: 'Queda igual.', changed: false });
    expect((await talked([says('')])).result.summary).toBe(serverTexts().assist.noChanges);
  });

  it('never lowers the format of the file', async () => {
    const text = 'flow right format 2\na "A" [opacity: 0.5]\n';
    const { result, asked } = await talked([file('flow right\na "A"\n'), file('flow right format 2\na "A2"\n', 'ok')], { text });
    expect(turnText(lastTurn(asked[1]))).toContain('Keep format 2');
    expect(result.text).toContain('format 2');
  });

  it('a cut answer is an error, and what is spent is told', async () => {
    const { chat } = scripted(says('```oak\nflow', { stop: 'cut' }));
    const { events, onEvent } = listener();
    await expect(converse(inputOf(), depsOf(chat), { onEvent })).rejects.toEqual(new AssistError(502, serverTexts().assist.cut));
    expect(events.map(({ type }) => type)).toEqual(['usage']);
  });
});

describe('what a model without tools is told', () => {
  it('the chapters that the diagram and the request need, and no more', async () => {
    const { asked } = await talked([says('ok')]);
    const system = asked[0]?.system ?? '';
    expect(system).toContain(BOOK.core);
    expect(system).toContain(chapter('flow'));
    for (const id of ['gantt', 'motion', 'pages', 'data-cases']) expect(system).not.toContain(chapter(id));
    expect(system.length).toBeLessThan(90_000);
    const moving = await talked([says('ok')], { prompt: 'Anima el pedido con un paquete' });
    expect(moving.asked[0]?.system).toContain(chapter('motion'));
  });

  it.each([
    ['nothing more', FLOW_OAK, 'Cambia B', { type: 'flow', usesStyles: false, usesMotion: false, usesData: false, usesFour: false, usesPages: false }],
    ['a style in the file', 'flow right format 2\nstyle .x [fill: "#fff000"]\na "A"\n', 'Cambia B', { usesStyles: true }],
    ['transparency in the request', FLOW_OAK, 'Hazlo más transparente', { usesStyles: true }],
    ['format 4 in the file', 'flow right format 4\nvalue v "1"\na "A {{v}}"\n', 'Cambia B', { usesFour: true }],
    ['a template in the request', FLOW_OAK, 'Haz una plantilla con A', { usesFour: true }],
    ['pages', 'pages "T"\npage p "P"\n  er\n  entity x\n', 'Cambia B', { type: 'er', usesPages: true }],
    ['an empty file', '', 'Dibuja un flujo', { usesPages: false }],
  ])('knows what it uses: %s', (_name, text, prompt, needs) => {
    const input = inputOf({ text });
    expect(needsOf(new WorkingCopy(input, depsOf(scripted().chat)), prompt)).toMatchObject(needs);
  });

  it('every valid technology and local icon, because it cannot look for them', async () => {
    const { asked } = await talked([says('ok')]);
    const words = new Set((asked[0]?.system ?? '').split(/[\s,]+/));
    expect([...TECH.keys(), ...LOCAL_ICONS].filter((key) => !words.has(key))).toEqual([]);
  });

  it('the images of the person go with the request', async () => {
    const { asked } = await talked([says('ok')], { images: [PNG] });
    expect(lastTurn(asked[0])).toMatchObject({ parts: [{ type: 'text' }, PNG] });
  });
});
