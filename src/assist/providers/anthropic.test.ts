import { describe, expect, it } from 'vitest';
import { bodyOf, bytesOf, CLAUDE_USAGE, claudeAnswer, claudeEvents, claudeSays, claudeText, eventStream, modelService, refusal, type ServiceReply } from '../../test-utils/model-service.js';
import type { ChatReply, ChatRequest, ToolSpec, Turn } from '../chat.js';
import { chatWith } from '../providers.js';

const TOOLS: ToolSpec[] = [{ name: 'read', description: 'Reads it', schema: { type: 'object', properties: { ref: { type: 'string' } } } }];
const user = (text: string): Turn => ({ role: 'user', parts: [{ type: 'text', text }] });
const request = (over: Partial<ChatRequest> = {}): ChatRequest => ({ system: 'You draw', turns: [user('hi')], tools: TOOLS, ...over });

function claude(model: string, ...replies: ServiceReply[]) {
  const service = modelService(...replies);
  return { calls: service.calls, chat: chatWith({ provider: 'anthropic', model, key: 'sk-1', baseUrl: '', fetch: service.fetch }) };
}

const THINKING = { type: 'thinking', thinking: 'Let me see', signature: 'c2lnbmVk' };
const call = (id: string, input: unknown = { ref: 'ñandú' }) => ({ type: 'tool_use', id, name: 'read', input });

describe('Claude', () => {
  it('asks for a stream, with the tools, the system and the end of the turns in the cache', async () => {
    const { chat, calls } = claude('claude-sonnet-5-6', claudeSays('ok'));
    await chat(request({ turns: [user('one'), { role: 'assistant', text: 'two', calls: [] }, user('three')] }));
    expect(calls[0]).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': 'sk-1', 'anthropic-version': '2023-06-01' } });
    const cache_control = { type: 'ephemeral' };
    expect(calls[0]?.body).toEqual({
      model: 'claude-sonnet-5-6',
      max_tokens: 64_000,
      stream: true,
      tools: [{ name: 'read', description: 'Reads it', input_schema: TOOLS[0]?.schema, eager_input_streaming: true }],
      system: [{ type: 'text', text: 'You draw', cache_control }],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'one' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'two' }] },
        { role: 'user', content: [{ type: 'text', text: 'three', cache_control }] },
      ],
      fallbacks: 'default',
    });
  });

  it.each([
    ['claude-opus-5-6', true],
    ['claude-haiku-5-5', false],
  ])('asks %s for a fallback only when it has one', async (model, has) => {
    const { chat, calls } = claude(model, claudeSays('ok'));
    await chat(request({ tools: [] }));
    expect('fallbacks' in (calls[0]?.body ?? {})).toBe(has);
    expect('anthropic-beta' in (calls[0]?.headers ?? {})).toBe(has);
    expect(calls[0]?.body).not.toHaveProperty('tools');
  });

  it('reads the same answer wherever the stream is cut', async () => {
    const content = [THINKING, { type: 'text', text: 'Veo un ñandú 🐦' }, call('t1'), call('t2', {})];
    const whole = bytesOf(claudeText(content, 'tool_use').replaceAll('\n', '\r\n'));
    const expected: ChatReply = {
      turn: { role: 'assistant', text: 'Veo un ñandú 🐦', calls: [{ id: 't1', name: 'read', input: { ref: 'ñandú' } }, { id: 't2', name: 'read', input: {} }], raw: content },
      stop: 'tools',
      usage: { input: 10, output: 50, cacheRead: 200, cacheWrite: 30 },
    };
    for (let at = 1; at < whole.length; at++) {
      const said: string[] = [];
      const { chat } = claude('m', new Response(bodyOf([whole.slice(0, at), whole.slice(at)])));
      expect(await chat(request({ onText: (piece) => said.push(piece) }))).toEqual(expected);
      expect(said.join('')).toBe('Veo un ñandú 🐦');
    }
  });

  it('sends its message back as it came, and the answers of the tools together with their images', async () => {
    const content = [THINKING, { type: 'thinking', thinking: '', signature: 'ZW1wdHk=' }, { type: 'text', text: 'Looking' }, call('t1'), call('t2')];
    const { chat, calls } = claude('m', claudeAnswer(content, 'tool_use'), claudeSays('Done'));
    const first = await chat(request());
    const answers: Turn = {
      role: 'tools',
      answers: [
        { id: 't1', parts: [{ type: 'text', text: 'the drawing' }, { type: 'image', media: 'image/png', data: 'AAAA' }] },
        { id: 't2', parts: [{ type: 'text', text: 'no such ref' }], isError: true },
      ],
    };
    const second = await chat(request({ turns: [user('hi'), first.turn, answers] }));
    expect(second).toMatchObject({ stop: 'end', turn: { text: 'Done', calls: [] } });
    const messages = calls[1]?.body.messages as unknown[];
    expect(messages.slice(1)).toEqual([
      { role: 'assistant', content },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'the drawing' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] },
          { type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: 'no such ref' }], is_error: true, cache_control: { type: 'ephemeral' } },
        ],
      },
    ]);
  });

  it('tells a call whose arguments are not JSON, and can still send its turn back', async () => {
    const { chat, calls } = claude('m', claudeAnswer([call('t1', '{"ref": "a'), call('t2', '')], 'tool_use'), claudeSays('ok'));
    const { turn } = await chat(request());
    expect(turn.calls).toEqual([
      { id: 't1', name: 'read', input: {}, broken: '{"ref": "a' },
      { id: 't2', name: 'read', input: {} },
    ]);
    await chat(request({ turns: [user('hi'), turn, { role: 'tools', answers: [{ id: 't1', parts: [] }, { id: 't2', parts: [] }] }] }));
    expect(calls[1]?.body.messages).toMatchObject([{}, { content: [{ id: 't1', input: { INVALID_JSON: '{"ref": "a' } }, { id: 't2', input: {} }] }, {}]);
  });

  it('after a fallback runs only the calls of the model that finished, and leaves out what the other one thought', async () => {
    const boundary = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } };
    const theirs = { type: 'thinking', thinking: 'mine', signature: 'Yg==' };
    const content = [THINKING, { type: 'text', text: 'I start' }, call('old'), boundary, theirs, { type: 'text', text: ' and go on' }, call('new')];
    const iterations = [{ type: 'message', input_tokens: 5, output_tokens: 7 }, { type: 'fallback_message', input_tokens: 10, output_tokens: 50, cache_read_input_tokens: 200 }];
    const { chat, calls } = claude('m', claudeAnswer(content, 'tool_use', { output_tokens: 50, iterations }), claudeSays('ok'));
    const { turn, usage } = await chat(request());
    expect(turn.calls.map(({ id }) => id)).toEqual(['new']);
    expect(turn.raw).toEqual(content);
    expect(usage).toEqual({ input: 15, output: 57, cacheRead: 200, cacheWrite: 0 });
    await chat(request({ turns: [user('hi'), turn, { role: 'tools', answers: [{ id: 'new', parts: [{ type: 'text', text: 'x' }] }] }] }));
    expect(calls[1]?.body.messages).toMatchObject([{}, { content: [content[1], boundary, theirs, content[5], content[6]] }, {}]);
  });

  it.each([
    ['end_turn', 'end'],
    ['max_tokens', 'cut'],
    ['model_context_window_exceeded', 'cut'],
    ['refusal', 'refused'],
  ])('says how it ended with %s, and runs no call of it', async (reason, stop) => {
    const { chat, calls } = claude('m', claudeAnswer([THINKING, call('t1')], reason), claudeSays('ok'));
    const reply = await chat(request());
    expect(reply).toMatchObject({ stop, turn: { calls: [] } });
    await chat(request({ turns: [user('hi'), reply.turn, user('go on')] }));
    expect(calls[1]?.body.messages).toMatchObject([{}, { content: [THINKING, { type: 'text', text: '(cut)' }] }, {}]);
  });

  it('goes on with a turn that the service paused, as one answer', async () => {
    const { chat, calls } = claude('m', claudeAnswer([{ type: 'text', text: 'One' }], 'pause_turn'), claudeAnswer([{ type: 'text', text: ', two' }]));
    const reply = await chat(request());
    expect(reply).toMatchObject({ stop: 'end', turn: { text: 'One, two', raw: [{ text: 'One' }, { text: ', two' }] }, usage: { input: 20, output: 100 } });
    expect(calls[1]?.body.messages).toMatchObject([{ role: 'user' }, { role: 'assistant', content: [{ type: 'text', text: 'One' }] }]);
  });

  it('asks for less when the model writes less, and remembers it', async () => {
    const limit = refusal(400, { error: { message: 'max_tokens: 64000 > 32000, which is the maximum allowed number of output tokens for claude-old' } });
    const { chat, calls } = claude('claude-old', limit, claudeSays('ok'));
    await chat(request());
    await chat(request());
    expect(calls.map(({ body }) => body.max_tokens)).toEqual([64_000, 32_000, 32_000]);
  });

  it('separates the texts of one answer, and counts what they cost', async () => {
    const { chat } = claude('claude-sonnet-5-6', claudeAnswer([{ type: 'text', text: 'One.' }, THINKING, { type: 'text', text: 'Two.' }]));
    const { turn, usage } = await chat(request());
    expect(turn.text).toBe('One.\n\nTwo.');
    expect(usage.cost).toBeCloseTo((10 * 2 + 50 * 10 + 200 * 0.1 + 30 * 2.5) / 1e6);
  });

  it('never takes as whole an answer that ends early', async () => {
    const text = claudeText([call('t1')], 'tool_use');
    const { chat } = claude('m', eventStream(text.slice(0, text.indexOf('event: message_stop'))));
    await expect(chat(request())).rejects.toMatchObject({ status: 502, message: expect.stringContaining('se cortó antes de terminar') as string });
  });

  it('tells a failure in the middle of the stream', async () => {
    const started = claudeEvents({ type: 'message_start', message: { usage: CLAUDE_USAGE } }, { type: 'error', error: { type: 'overloaded_error', message: 'SECRET' } });
    const { chat, calls } = claude('m', eventStream(started));
    await expect(chat(request())).rejects.toMatchObject({ status: 502, message: expect.stringContaining('Anthropic está saturado') as string });
    expect(calls).toHaveLength(1);
  });

  it('needs a key', async () => {
    const service = modelService(claudeSays('ok'));
    const chat = chatWith({ provider: 'anthropic', model: 'm', key: undefined, baseUrl: '', fetch: service.fetch });
    await expect(chat(request())).rejects.toMatchObject({ status: 401 });
    expect(service.calls).toHaveLength(0);
  });
});
