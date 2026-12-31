import { graphKind, GRAPHS, type Container, type JsonObject } from '../model/index.js';
import { isRefusal, resolveRef, type Refusal } from './refs.js';
import { commandsTexts } from '../i18n/commands.js';

/** The top of the diagram, where a command takes a group. */
const ROOT = 'root';

/** The group a ref names, to put boxes in it: a flow lane, an architecture zone, a composite state or a class namespace. */
export function containerFor(doc: JsonObject, ref: string | undefined, what: string): Container | Refusal {
  if (ref === undefined || ref === ROOT) return { kind: 'root' };
  const texts = commandsTexts().elements;
  const kind = graphKind(doc);
  const group = kind && GRAPHS[kind].container;
  if (!kind || !group || group === 'none') return { refused: `${what}: ${texts.noGroups(kind)}` };
  const target = resolveRef(doc, ref);
  if (isRefusal(target)) return target;
  if (group === 'lane' && target.kind === 'lane') return { kind: 'lane', id: target.id };
  if (group !== 'lane' && target.kind === 'zone') return { kind: 'zone', id: target.id };
  return { refused: `${what}: ${texts.notGroup(ref, texts.groupNoun[kind])}` };
}
