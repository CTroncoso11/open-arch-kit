import { hostname } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import * as Effect from 'effect/Effect';
import { z } from 'zod';
import { CLOUD_BASE, cloudPaths } from '../cloud-api.js';
import { attempt, messageOf, OutsideFailure } from '../effects.js';
import { connectTexts } from '../i18n/connect.js';
import { openUrl } from '../net.js';
import { findAgents, setUpAgent, thisComputer, type Computer } from './agents.js';
import { AGENT_NAMES, ConnectClaimSchema, ConnectStartedSchema, MAX_COMPUTER, mcpEntry, PACKAGE, type Agent, type ConnectRequest } from './contract.js';

const POLL_MS = 2000;
const REQUEST_MS = 15_000;

export interface ConnectArgs {
  /** The editor to connect to; undefined for the files of this computer. */
  url: string | undefined;
  /** Only this agent; by default, all that are installed. */
  agent?: Exclude<Agent, 'other'>;
  /** Prints the settings for another program instead of writing them. */
  print: boolean;
}

export interface ConnectDeps {
  computer?: Computer;
  fetch?: typeof fetch;
  open?: (url: string) => void;
  sleep?: (ms: number) => Promise<unknown>;
  /** What the user reads. */
  say?: (line: string) => void;
  /** What another program could read: only the settings of `--print`. */
  out?: (text: string) => void;
}

type Tokens = Partial<Record<Agent, string>>;

const within = (ms: number) => Effect.timeoutOrElse({ duration: ms, orElse: () => Effect.fail(new OutsideFailure({ message: `timeout, ${ms / 1000} s`, transient: true })) });

/** Asks the user, in the browser, to let these agents into the account. */
const authorize = (url: string, request: ConnectRequest, deps: Required<Omit<ConnectDeps, 'computer' | 'out'>>): Effect.Effect<Tokens, Error> =>
  Effect.gen(function* () {
    const t = connectTexts();
    const post = (path: string, body: object): Effect.Effect<Response, OutsideFailure> =>
      attempt((signal) => deps.fetch(`${url}${CLOUD_BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })).pipe(within(REQUEST_MS));
    const started = yield* post(cloudPaths.connect, request);
    if (!started.ok) return yield* Effect.fail(new Error(t.refused(url, started.status)));
    const { device, code, seconds } = yield* Effect.promise(async () => ConnectStartedSchema.parse(await started.json()));
    const page = `${url}/#/c/${code}`;
    deps.say(t.openPage(page));
    deps.say(t.code(code));
    deps.open(page);
    const expired = Effect.fail(new Error(t.expired));
    /** The tokens once the user says yes. A cut in the network or a restart of the server: the next turn asks again. */
    const claim = Effect.gen(function* () {
      yield* attempt(() => deps.sleep(POLL_MS));
      const res = yield* post(cloudPaths.connectClaim, { device }).pipe(Effect.orElseSucceed(() => undefined));
      if (res?.status === 404) return yield* expired;
      if (!res?.ok) return undefined;
      const answer = yield* Effect.promise(async () => ConnectClaimSchema.parse(await res.json()));
      return answer.state === 'approved' ? answer.tokens : undefined;
    });
    const tokens = yield* claim.pipe(Effect.repeat({ until: (found) => found !== undefined }), Effect.timeoutOrElse({ duration: seconds * 1000, orElse: () => expired }));
    return tokens ?? {};
  });

const ModeSchema = z.object({ mode: z.string() });

/** Whether the editor has accounts. On a computer of one's own, the agent enters without a token. */
const hasAccounts = (url: string, ask: typeof fetch): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    const t = connectTexts();
    const res = yield* attempt((signal) => ask(`${url}${CLOUD_BASE}${cloudPaths.config}`, { signal })).pipe(
      within(REQUEST_MS),
      Effect.mapError((err) => new Error(t.unreachable(url, err.message))),
    );
    const body: unknown = res.ok ? yield* attempt((): Promise<unknown> => res.json()).pipe(Effect.orElseSucceed(() => undefined)) : undefined;
    const config = ModeSchema.safeParse(body);
    return config.success ? config.data.mode === 'cloud' : yield* Effect.fail(new Error(t.notAnEditor(url)));
  });

const tokensOf = (url: string, request: ConnectRequest, deps: Required<Omit<ConnectDeps, 'computer' | 'out'>>): Promise<Tokens> =>
  Effect.runPromise(Effect.flatMap(hasAccounts(url, deps.fetch), (accounts) => (accounts ? authorize(url, request, deps) : Effect.succeed({}))));

/** Connects the agents of this computer to an editor. Returns false when one of them could not be set up. */
export async function connectAgents(args: ConnectArgs, deps: ConnectDeps = {}): Promise<boolean> {
  const t = connectTexts();
  const { computer = thisComputer(), fetch: ask = fetch, open = openUrl, sleep = wait, say = console.error, out = console.log } = deps;
  const agents: Agent[] = args.print ? ['other'] : args.agent ? [args.agent] : findAgents(computer);
  if (agents.length === 0) throw new Error(t.noAgents);
  const { url } = args;
  const tokens = url === undefined ? {} : await tokensOf(url, { agents, computer: hostname().slice(0, MAX_COMPUTER) }, { fetch: ask, open, sleep, say });
  const entryOf = (agent: Agent) => mcpEntry({ ...(url !== undefined && { url }), ...(tokens[agent] !== undefined && { token: tokens[agent] }) });
  let done = 0;
  for (const agent of agents) {
    if (agent === 'other') {
      say(tokens.other === undefined ? t.pasteSettings : `${t.pasteSettings} ${t.hasToken}`);
      out(JSON.stringify({ mcpServers: { [PACKAGE]: entryOf(agent) } }, null, 2));
      return true;
    }
    try {
      await setUpAgent(agent, entryOf(agent), computer);
      done += 1;
      say(t.ready(AGENT_NAMES[agent]));
    } catch (err) {
      say(t.failed(AGENT_NAMES[agent], messageOf(err)));
    }
  }
  if (done > 0) say(t.restart);
  return done === agents.length;
}
