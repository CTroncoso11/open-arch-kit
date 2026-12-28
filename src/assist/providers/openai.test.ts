import { describe, expect, it } from 'vitest';
import { bodyOf, bytesOf, completion, completionSays, completionText, eventStream, modelService, refusal, type ServiceReply } from '../../test-utils/model-service.js';
import type { ChatRequest, ToolSpec, Turn } from '../chat.js';
import { chatWith } from '../providers.js';

const TOOLS: ToolSpec[] = [{ name: 'read', description: 'Reads it', schema: { type: 'object' } }];
const user = (text: string): Turn => ({ role: 'user', parts: [{ type: 'text', text }] });
const request = (over: Partial<ChatRequest> = {}): ChatRequest => ({ system: 'You draw', turns: [user('hi')], tools: TOOLS, ...over });

function model(...replies: ServiceReply[]) {
  const service = modelService(...replies);
  return { calls: service.calls, chat: chatWith({ provider: 'openai-compatible', model: 'm', key: 'sk-1', baseUrl: 'https://api.example/v1/', name: 'Example', fetch: service.fetch }) };
}

type Data = Record<string, unknown>;
const callPiece = (index: number, args: string, over: Data = {}): Data => ({ tool_calls: [{ index, function: { arguments: args }, ...over }] });
const callStart = (index: number, id: string, args = '', over: Data = {}): Data => ({ tool_calls: [{ index, id, type: 'function', function: { name: 'read', arguments: args }, ...over }] });
const answersOf = (...ids: string[]): Turn => ({ role: 'tools', answers: ids.map((id) => ({ id, parts: [{ type: 'text', text: `about ${id}` }] })) });

/** The message that goes back after a turn with calls. */
async function sentBack(deltas: Data[]): Promise<{ message: unknown; ids: string[]; inputs: unknown[] }> {
  const { chat, calls } = model(completion(deltas, 'tool_calls'), completionSays('ok'));
  const { turn } = await chat(request());
  const ids = turn.calls.map(({ id }) => id);
  await chat(request({ turns: [user('hi'), turn, answersOf(...ids)] }));
  return { message: (calls[1]?.body.messages as unknown[])[2], ids, inputs: turn.calls.map(({ input }) => input) };
}

describe('an OpenAI-compatible service', () => {
  it('asks for a stream with the count of its tokens, and the tools as functions', async () => {
    const { chat, calls } = model(completionSays('ok'));
    await chat(request());
    expect(calls[0]).toMatchObject({ url: 'https://api.example/v1/chat/completions', headers: { authorization: 'Bearer sk-1' } });
    expect(calls[0]?.body).toEqual({
      model: 'm',
      stream: true,
      stream_options: { include_usage: true },
      messages: [{ role: 'system', content: 'You draw' }, { role: 'user', content: 'hi' }],
      tools: [{ type: 'function', function: { name: 'read', description: 'Reads it', parameters: { type: 'object' } } }],
    });
  });

  it('reads the same answer wherever the stream is cut', async () => {
    const deltas = [{ role: 'assistant', content: 'Veo un ' }, { content: 'ñandú 🐦' }, callStart(0, 'a'), callStart(1, 'b'), callPiece(0, '{"ref":'), callPiece(1, '{}'), callPiece(0, '"ñ"}')];
    const usage = { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 10 }, cost: 0.004 };
    const whole = bytesOf(`: OPENROUTER PROCESSING\r\n\r\n${completionText(deltas, 'tool_calls', usage).replaceAll('\n', '\r\n')}`);
    for (let at = 1; at < whole.length; at++) {
      const said: string[] = [];
      const { chat } = model(new Response(bodyOf([whole.slice(0, at), whole.slice(at)])));
      const reply = await chat(request({ onText: (piece) => said.push(piece) }));
      expect(said).toEqual(['Veo un ', 'ñandú 🐦']);
      expect(reply).toMatchObject({ stop: 'tools', usage: { input: 30, output: 20, cacheRead: 60, cacheWrite: 10, cost: 0.004 }, turn: { text: 'Veo un ñandú 🐦' } });
      expect(reply.turn.calls).toEqual([{ id: 'a', name: 'read', input: { ref: 'ñ' } }, { id: 'b', name: 'read', input: {} }]);
    }
  });

  it('sends back the reasoning of DeepSeek', async () => {
    const { message } = await sentBack([{ role: 'assistant', content: null, reasoning_content: 'Let me' }, { reasoning_content: ' see' }, callStart(0, 'a', '{}')]);
    expect(message).toEqual({ role: 'assistant', content: null, reasoning_content: 'Let me see', tool_calls: [{ id: 'a', type: 'function', function: { name: 'read', arguments: '{}' } }] });
  });

  it('sends back the signature that Gemini puts in a call', async () => {
    const extra_content = { google: { thought_signature: 'c2ln' } };
    const { message } = await sentBack([callStart(0, 'a', '{"ref":"x"}', { extra_content })]);
    expect(message).toMatchObject({ tool_calls: [{ id: 'a', extra_content, function: { name: 'read', arguments: '{"ref":"x"}' } }] });
  });

  it('sends back the details of the reasoning of OpenRouter, each one whole', async () => {
    const detail = (over: Data): Data => ({ reasoning_details: [{ type: 'reasoning.text', index: 0, format: 'x', ...over }] });
    const secret = { type: 'reasoning.encrypted', index: 1, data: 'AAA', id: 'r1' };
    const { message } = await sentBack([detail({ text: 'Let' }), detail({ text: ' me' }), detail({ signature: 'c2ln' }), { reasoning_details: [secret] }, { reasoning_details: [{ ...secret, data: 'BBB' }] }, callStart(0, 'a', '{}')]);
    expect(message).toMatchObject({ reasoning_details: [{ type: 'reasoning.text', index: 0, format: 'x', text: 'Let me', signature: 'c2ln' }, secret, { ...secret, data: 'BBB' }] });
  });

  it('tells apart calls that come with the same index or with none, and names the ones without an id', async () => {
    const same = await sentBack([callStart(0, 'a', '{"ref":"1"}'), callStart(0, 'b', '{"ref":"2"}')]);
    expect(same).toMatchObject({ ids: ['a', 'b'], inputs: [{ ref: '1' }, { ref: '2' }] });
    const none = await sentBack([{ tool_calls: [{ id: 'a', function: { name: 'read', arguments: '{"ref"' } }] }, { tool_calls: [{ function: { arguments: ':"1"}' } }] }]);
    expect(none).toMatchObject({ ids: ['a'], inputs: [{ ref: '1' }] });
    const unnamed = await sentBack([{ tool_calls: [{ index: 0, function: { name: 'read', arguments: { ref: '1' } } }] }]);
    expect(unnamed).toMatchObject({ ids: ['call_1_0'], inputs: [{ ref: '1' }], message: { tool_calls: [{ id: 'call_1_0' }] } });
  });

  it('tells a call whose arguments are not JSON, and sends back something that is', async () => {
    const { chat, calls } = model(completion([callStart(0, 'a', '{"ref": "x'), callStart(1, 'b')], 'tool_calls'), completionSays('ok'));
    const { turn } = await chat(request());
    expect(turn.calls).toEqual([{ id: 'a', name: 'read', input: {}, broken: '{"ref": "x' }, { id: 'b', name: 'read', input: {} }]);
    await chat(request({ turns: [user('hi'), turn, answersOf('a', 'b')] }));
    expect(calls[1]?.body.messages).toMatchObject([{}, {}, { tool_calls: [{ function: { arguments: '{"INVALID_JSON":"{\\"ref\\": \\"x"}' } }, { function: { arguments: '{}' } }] }, {}, {}]);
  });

  it('puts the images of the tools in one message after all their answers', async () => {
    const { chat, calls } = model(completionSays('ok'));
    const image = { type: 'image', media: 'image/webp', data: 'AAAA' } as const;
    const asked: Turn = { role: 'assistant', text: '', calls: [{ id: 'a', name: 'read', input: {} }, { id: 'b', name: 'read', input: { ref: 'x' } }] };
    const answers: Turn = { role: 'tools', answers: [{ id: 'a', parts: [image] }, { id: 'b', parts: [{ type: 'text', text: 'no' }], isError: true }] };
    await chat(request({ turns: [{ role: 'user', parts: [{ type: 'text', text: 'like this' }, image] }, asked, answers] }));
    const image_url = { url: 'data:image/webp;base64,AAAA' };
    expect((calls[0]?.body.messages as unknown[]).slice(1)).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'like this' }, { type: 'image_url', image_url }] },
      { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'read', arguments: '{}' } }, { id: 'b', type: 'function', function: { name: 'read', arguments: '{"ref":"x"}' } }] },
      { role: 'tool', tool_call_id: 'a', content: 'The image is in the next message.' },
      { role: 'tool', tool_call_id: 'b', content: 'Error: no' },
      { role: 'user', content: [{ type: 'text', text: 'Image of the answer a:' }, { type: 'image_url', image_url }] },
    ]);
  });

  it.each([
    ['stop', 'end'],
    ['length', 'cut'],
    ['content_filter', 'refused'],
  ])('says how it ended with %s', async (reason, stop) => {
    const { chat } = model(completion([{ content: 'x' }], reason));
    expect(await chat(request())).toMatchObject({ stop, turn: { text: 'x', calls: [] } });
  });

  it('runs the calls of a service that says "stop" after them, and never those of an answer that was cut', async () => {
    const { chat, calls } = model(completion([callStart(0, 'a', '{}')], 'stop'), completion([callStart(0, 'a', '{"re')], 'length'), completionSays('ok'));
    expect(await chat(request())).toMatchObject({ stop: 'tools', turn: { calls: [{ id: 'a' }] } });
    const cut = await chat(request());
    expect(cut).toMatchObject({ stop: 'cut', turn: { calls: [] } });
    await chat(request({ turns: [user('hi'), cut.turn, user('go on')] }));
    expect((calls[2]?.body.messages as unknown[])[2]).toEqual({ role: 'assistant', content: '(cut)' });
  });

  it('does not ask again for the count of tokens to a service that refuses it', async () => {
    const { chat, calls } = model(refusal(400, { error: { message: 'Unknown parameter: stream_options' } }), completionSays('ok'));
    expect((await chat(request())).turn.text).toBe('ok');
    await chat(request());
    expect(calls.map(({ body }) => 'stream_options' in body)).toEqual([true, false, false]);
  });

  it('takes a service that answers without a stream', async () => {
    const { chat } = model(Response.json({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } }));
    expect(await chat(request())).toMatchObject({ stop: 'end', turn: { text: 'ok' }, usage: { input: 3, output: 1 } });
    expect(await model(Response.json({ choices: [{ message: { content: 'ok' } }] })).chat(request())).toMatchObject({ stop: 'end', turn: { text: 'ok' } });
  });

  it('needs no [DONE], but needs to know that the answer ended', async () => {
    const text = completionText([{ content: 'x' }]).replace('data: [DONE]\n\n', '');
    expect((await model(eventStream(text)).chat(request())).turn.text).toBe('x');
    expect((await model(() => eventStream(text, new Error('reset'))).chat(request())).turn.text).toBe('x');
    const early = `data: ${JSON.stringify({ choices: [{ delta: { content: 'x' } }] })}\n\n`;
    for (const reply of [eventStream(early), () => eventStream(early, new Error('reset'))]) {
      await expect(model(reply).chat(request())).rejects.toMatchObject({ status: 502, message: expect.stringContaining('Example se cortó') as string });
    }
  });

  it.each([
    [{ error: { code: 429, message: 'SECRET' }, choices: [{ delta: {}, finish_reason: 'error' }] }, 429],
    [{ error: 'SECRET' }, 502],
    [{ choices: [{ delta: {}, finish_reason: 'error' }] }, 502],
  ])('tells a failure in the middle of the stream: %j', async (event, status) => {
    const { chat, calls } = model(eventStream(`data: ${JSON.stringify({ choices: [{ delta: { content: 'x' } }] })}\n\ndata: ${JSON.stringify(event)}\n\n`));
    const err: unknown = await chat(request()).catch((e: unknown) => e);
    expect(err).toMatchObject({ status });
    expect(String(err)).not.toContain('SECRET');
    expect(calls).toHaveLength(1);
  });
});
