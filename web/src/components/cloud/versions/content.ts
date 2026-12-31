import type { Version } from '../../../api/cloud';
import type { ReplacedVersion } from '../../../../../src/cloud-api.ts';
import { FileKindSchema, type FileKind } from '../../../api/schemas';
import { animationSummary } from '../../../../../src/model/animation-diff.ts';
import { countLabel, diffDocs, diffSummary, isChanged, isDiffable, withDefinitions } from '../../../../../src/model/diff.ts';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { graphKind } from 'oak-format/engine/model/ops.js';
import { asPages } from '../../../../../src/model/one-page.ts';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { KIND_LABEL } from '../../shell/kinds';

const t = collabTexts().versions;
const DAY_MS = 86_400_000;

const capitalized = (text: string): string => text.charAt(0).toLocaleUpperCase(uiLang()) + text.slice(1);

const COUNTED: readonly (readonly [string, string, string])[] = [
  ['pages', t.page, t.pages],
  ['nodes', t.node, t.nodes],
  ['edges', t.edge, t.edges],
  ['groups', t.group, t.groups],
];

export const kindOf = (content: JsonObject): FileKind | undefined => {
  const kind = FileKindSchema.safeParse(content.type);
  return kind.success ? kind.data : undefined;
};

/** «Flujo · Pedidos · 4 nodos · 3 conexiones»: what a saved version holds. */
export function contentSummary(content: JsonObject): string {
  const kind = kindOf(content);
  const parts = [kind ? KIND_LABEL[kind] : '', typeof content.title === 'string' ? content.title : ''];
  for (const [key, one, many] of COUNTED) {
    const list = content[key];
    if (Array.isArray(list)) parts.push(`${list.length} ${list.length === 1 ? one : many}`);
  }
  return capitalized(parts.filter(Boolean).join(' · ')) || t.unknownContent;
}

/** Items of `list` keyed by id; positions stand in for ids when the items have none. */
function keysOf(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.map((item, i) => (isObject(item) && typeof item.id === 'string' ? `id:${item.id}` : `at:${i}`));
}

/**
 * What changed from the version to `current`, the document as it is now: «1 agregado · 2 borrados» for diagrams the
 * canvas can compare (the same counts as Comparar), «+2 nodos, −1 conexión» for the rest.
 */
export function changesSince(before: JsonObject, now: JsonObject): string {
  // A document with one page is its diagram alone: beside one with a list, it has its page too.
  const isPaged = isPagesDoc(before) || isPagesDoc(now);
  const [version, current] = isPaged ? [asPages(before), asPages(now)] : [before, now];
  if (isDiffable(current) && graphKind(version) === graphKind(current)) {
    const diff = withDefinitions(diffDocs(resolveLook(version), resolveLook(current)), version, current);
    return isChanged(diff) ? t.since(diffSummary(diff)) : t.unchanged;
  }
  const parts: string[] = [];
  for (const [key, one, many] of COUNTED) {
    const before = new Set(keysOf(version[key]));
    const after = new Set(keysOf(current[key]));
    const added = [...after].filter((k) => !before.has(k)).length;
    const removed = [...before].filter((k) => !after.has(k)).length;
    if (added) parts.push(`+${countLabel(added, one, many)}`);
    if (removed) parts.push(`−${countLabel(removed, one, many)}`);
  }
  const { animation, definitions = [] } = withDefinitions(diffDocs(resolveLook(version), resolveLook(current)), version, current);
  if (animation) parts.push(animationSummary(animation));
  parts.push(...definitions);
  return parts.length ? t.since(parts.join(', ')) : t.sameElements;
}

/** The server names the automatic ones after their time, which the panel already shows, in the time of the person. */
export const versionName = ({ auto, name }: Version): string => (auto ? t.automatic : name || t.unnamed);

const startOfDay = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** «Hoy», «Ayer», «17 de diciembre»: the day of a version, in the time of the person. */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const ago = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (ago === 0 || ago === 1) return capitalized(new Intl.RelativeTimeFormat(uiLang(), { numeric: 'auto' }).format(-ago, 'day'));
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return capitalized(date.toLocaleDateString(uiLang(), { day: 'numeric', month: 'long', year }));
}

/** What the person loses with a save in a full document: `replaces` starts with the oldest one. */
export function replaceQuestion(replaces: readonly ReplacedVersion[]): string {
  const last = replaces.at(-1);
  if (!last) return '';
  const date = dayLabel(last.createdAt);
  return replaces.length === 1 ? t.replaceQuestion(last.name, date) : t.replaceManyQuestion(replaces.length, date);
}

export const timeLabel = (iso: string): string => new Date(iso).toLocaleTimeString(uiLang(), { timeStyle: 'short' });

interface VersionDay {
  label: string;
  versions: Version[];
}

/** The versions by day, in the order they come. */
export function byDay(versions: readonly Version[], now = new Date()): VersionDay[] {
  const days: VersionDay[] = [];
  for (const version of versions) {
    const label = dayLabel(version.createdAt, now);
    const last = days.at(-1);
    if (last?.label === label) last.versions.push(version);
    else days.push({ label, versions: [version] });
  }
  return days;
}
