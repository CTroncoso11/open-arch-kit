import { ask, type AskDeps, type AskInput, type AssistResult } from '../../src/assist/ask.js';
import type { Chat, ChatRequest, Part, Turn } from '../../src/assist/chat.js';
import { FLOW_OAK, PNG, reply, says, depsOf, inputOf } from '../../src/test-utils/assist-chat.js';
import { oldModule } from './old-copy.js';
import { REQUESTS } from './requests.js';

/* The letters that each request to the model carries, before and now, with a model that follows a script. It costs nothing. */

const BEFORE = 'adc1526';
/** About what an image of a drawing weighs: 1,500 tokens. */
const IMAGE = 5_000;

type Ask = (input: AskInput, deps: AskDeps) => Promise<AssistResult>;
interface OldAsk {
  ask: Ask;
}
interface Call {
  name: string;
  input: unknown;
}

/** What the model does: the calls of each turn. It asks for a chapter only when it does not have it. */
interface Play {
  name: string;
  input: Partial<AskInput>;
  chapters: readonly string[];
  turns: readonly (readonly Call[])[];
}

const partLetters = (part: Part): number => (part.type === 'image' ? IMAGE : part.text.length);
function turnLetters(turn: Turn): number {
  if (turn.role === 'user') return turn.parts.reduce((sum, part) => sum + partLetters(part), 0);
  if (turn.role === 'tools') return turn.answers.flatMap(({ parts }) => parts).reduce((sum, part) => sum + partLetters(part), 0);
  return turn.text.length + turn.calls.reduce((sum, { input }) => sum + JSON.stringify(input).length, 0);
}
const lettersOf = ({ system, tools, turns }: ChatRequest): number => system.length + JSON.stringify(tools).length + turns.reduce((sum, turn) => sum + turnLetters(turn), 0);

const edit = (old_text: string, new_text: string): Call => ({ name: 'edit_text', input: { edits: [{ old_text, new_text }] } });
const look: Call = { name: 'look', input: {} };

const THREE = `${FLOW_OAK}c "C"\nb -> c\n`;
const SCENE = 'animate scene loop\n  step : "Pasa el dato"\n    send dato a -> b [over: 1s]\n      send dato b -> c [over: 1s]\n';
const BIG = REQUESTS.find(({ text }) => text.includes('svc317 '))?.text ?? '';
const WIDE_READ: Call = { name: 'read', input: { what: 'lines' } };
const rename: Call = { name: 'run_commands', input: { calls: [{ name: 'set_text', args: { id: 'svc317', text: 'Cobros' } }] } };
const help: Call = { name: 'command_help', input: { names: ['set_text', 'style'] } };

const PLAYS: readonly Play[] = [
  {
    name: 'animate 3 boxes',
    input: { text: THREE, prompt: 'Anima esto' },
    chapters: ['motion', 'actions'],
    turns: [[edit('flow right', 'flow right format 2')], [edit('a "A"', 'packet dato [color: teal]\na "A"')], [edit('b -> c\n', `b -> c\n${SCENE}`)], [look], [look]],
  },
  { name: 'animate 3 boxes, all in one call', input: { text: THREE, prompt: 'Anima esto' }, chapters: ['motion', 'actions'], turns: [[{ name: 'write_file', input: { text: `${THREE.replace('flow right', 'flow right format 2\npacket dato [color: teal]')}${SCENE}` } }], [look]] },
  { name: 'rename one box', input: { prompt: 'Renombra B a Listo' }, chapters: [], turns: [[edit('b "B"', 'b "Listo"')]] },
  { name: 'big file, rename one box', input: { text: BIG, prompt: 'Renombra Servicio 317 a Cobros' }, chapters: [], turns: [[help], [rename]] },
  { name: 'big file, reads and looks', input: { text: BIG, prompt: 'Renombra Servicio 317 a Cobros' }, chapters: [], turns: [[WIDE_READ], [help], [rename], [look], [look], [look]] },
];

function player({ chapters, turns }: Play): { chat: Chat; letters: number[] } {
  const letters: number[] = [];
  let left: (readonly Call[])[] | undefined;
  const chat: Chat = async (request) => {
    letters.push(lettersOf(request));
    const opening = request.turns[0];
    const has = opening?.role === 'user' ? (/^# Chapters of the reference for this request \((.*)\)/m.exec(opening.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n'))?.[1]?.split(', ') ?? []) : [];
    left ??= [...chapters.filter((id) => !has.includes(id)).map((chapter): readonly Call[] => [{ name: 'guide', input: { chapter } }]), ...turns];
    const next = left.shift();
    return next ? reply({ calls: [...next] }) : says('Listo.');
  };
  return { chat, letters };
}

async function lettersWith(run: Ask, play: Play): Promise<number[]> {
  const { chat, letters } = player(play);
  const { errors, changed } = await run(inputOf(play.input), depsOf(chat, { look: async () => PNG }));
  if (!changed || errors.length > 0) throw new Error(`${play.name}: ${errors[0]?.message ?? 'nothing changed'}`);
  return letters;
}

const { ask: before } = (await oldModule(BEFORE, 'assist-steps-before', 'assist/ask.ts')) as OldAsk;
const total = (letters: readonly number[]): number => letters.reduce((sum, one) => sum + one, 0);
const tell = (letters: readonly number[]): string => `${letters.length} requests, ${total(letters)} (${letters.join(', ')})`;

console.log('| | before | now | less |\n|---|---|---|---|');
for (const play of PLAYS) {
  const [old, now] = [await lettersWith(before, play), await lettersWith(ask, play)];
  console.log(`| ${play.name} | ${tell(old)} | ${tell(now)} | ${Math.round((1 - total(now) / total(old)) * 100)} % |`);
}
