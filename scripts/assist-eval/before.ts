import { addUsage, NO_USAGE } from '../../src/assist/chat.js';
import { toJson } from '../../src/canvas-ops.js';
import { runCommands, type CommandCall } from '../../src/commands/index.js';
import { loadDoc, serialize } from '../../src/doc-text.js';
import { viewBoxes } from '../../src/mcp/boxes.js';
import { isObject } from '../../src/model/index.js';
import { oldModule } from './old-copy.js';
import type { Side } from './side.js';

/* The assistant of editor 0.8.0, to compare with: it runs from a copy of its own files. */

const COMMIT = '89241a3';

interface OldResult {
  text: string;
  summary: string;
  changed: boolean;
  errors: { message: string }[];
  commands?: CommandCall[];
}
interface OldAssist {
  assist(
    body: { file: string; text: string; prompt: string; selection: readonly string[] },
    options: { key: string; provider: string; model: string; fetch: (input: string, init: RequestInit) => Promise<Response> },
  ): Promise<OldResult>;
}
interface OldUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/** The editor ran the commands on the canvas. */
async function withCommands(text: string, calls: readonly CommandCall[]): Promise<string> {
  const file = toJson(loadDoc(text, 'eval.oak', 'oak').data);
  if (!isObject(file)) throw new Error('The file is not a diagram.');
  const { doc, refused } = runCommands(file, calls, { boxes: await viewBoxes(file, undefined), now: new Date().toISOString(), author: { name: 'eval', agent: true } });
  if (refused !== undefined) throw new Error(`refused: ${refused}`);
  return doc ? serialize(toJson(doc), 'oak', text) : text;
}

export const before: Side = async ({ text, prompt, selection = [] }, { key, model }) => {
  const { assist } = (await oldModule(COMMIT, 'assist-before', 'live-assist.ts')) as OldAssist;
  let usage = NO_USAGE;
  let steps = 0;
  const result = await assist(
    { file: 'eval.oak', text, prompt, selection },
    {
      key,
      provider: 'anthropic',
      model,
      fetch: async (input, init) => {
        const answer = await fetch(input, init);
        steps++;
        const said = answer.ok ? ((await answer.clone().json()) as { usage?: OldUsage }).usage : undefined;
        usage = addUsage(usage, { input: said?.input_tokens ?? 0, output: said?.output_tokens ?? 0, cacheRead: said?.cache_read_input_tokens ?? 0, cacheWrite: said?.cache_creation_input_tokens ?? 0 });
        return answer;
      },
    },
  );
  if (result.errors.length > 0) throw new Error(`the file is not right: ${result.errors[0]?.message}`);
  return { text: result.commands ? await withCommands(text, result.commands) : result.text, answer: result.summary, changed: result.changed, usage, steps };
};
