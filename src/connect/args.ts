import { z } from 'zod';
import { parseCliArgs } from '../cli-args.js';
import { connectTexts } from '../i18n/connect.js';
import { AGENTS, ONLINE_EDITOR } from './contract.js';
import type { ConnectArgs } from './run.js';

const AgentFlagSchema = z.enum(AGENTS).exclude(['other']);

/** The address of an editor, without the slash at the end. Only plain characters: it goes into a command. */
function serverUrl(text: string): string {
  let url: URL | undefined;
  try {
    url = new URL(text);
  } catch {
    url = undefined;
  }
  const clean = url && /^https?:$/.test(url.protocol) && !url.username && !url.password ? `${url.origin}${url.pathname}`.replace(/\/+$/, '') : '';
  if (!/^[\w.:/[\]-]+$/.test(clean)) throw new Error(connectTexts().badUrl(text));
  return clean;
}

/** Reads the arguments after `connect`; undefined when the user asks for help. */
export function parseConnectArgs(argv: string[]): ConnectArgs | undefined {
  const t = connectTexts();
  const { values } = parseCliArgs(
    {
      args: argv,
      allowPositionals: false,
      options: {
        to: { type: 'string' },
        local: { type: 'boolean', default: false },
        agent: { type: 'string' },
        print: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    },
    t.usage,
  );
  if (values.help) return undefined;
  if (values.local && values.to !== undefined) throw new Error(t.localOrTo);
  const agent = AgentFlagSchema.optional().safeParse(values.agent);
  if (!agent.success) throw new Error(t.badAgent(AgentFlagSchema.options.join(', ')));
  return { url: values.local ? undefined : serverUrl(values.to ?? ONLINE_EDITOR), print: values.print, ...(agent.data && { agent: agent.data }) };
}
