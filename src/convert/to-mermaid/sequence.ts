import type { MessageKind, Participant, SeqBlock, SeqMessage, SeqStep, SequenceSpec } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { MermaidIds, baseLosses, indent, statusLoss, joinLines, plain } from './common.js';
import { convertTexts } from '../../i18n/convert.js';

const ARROW: Record<MessageKind, string> = { sync: '->>', async: '-)', reply: '-->>', create: '->>', destroy: '->>' };
const ELSE_WORD: Partial<Record<SeqBlock['block'], string>> = { alt: 'else', par: 'and', critical: 'option' };

const isBlock = (s: SeqStep): s is SeqBlock => 'block' in s;
const isMessage = (s: SeqStep): s is SeqMessage => 'from' in s;

const text = (s: string | undefined): string => plain(s ?? '').replace(/\r?\n/g, '<br/>');

function createdLater(steps: SeqStep[]): Set<string> {
  const seen = new Set<string>();
  const later = new Set<string>();
  const walk = (list: SeqStep[]): void => {
    for (const s of list) {
      if (isBlock(s)) {
        walk(s.steps);
        for (const branch of s.else) walk(branch.steps);
      } else if (isMessage(s)) {
        if (s.kind === 'create' && !seen.has(s.to)) later.add(s.to);
        seen.add(s.from);
        seen.add(s.to);
      } else if ('note' in s) s.over.forEach((p) => seen.add(p));
    }
  };
  walk(steps);
  return later;
}

export function sequenceToMermaid(spec: SequenceSpec, losses: Losses): string {
  baseLosses(spec, losses, false);
  const ids = new MermaidIds(spec.participants.map((p) => p.id));
  const byId = new Map(spec.participants.map((p) => [p.id, p]));
  const later = createdLater(spec.steps);
  const declare = (p: Participant): string => {
    if (p.kind !== 'participant' && p.kind !== 'actor') losses.add(convertTexts().toSequence.participantKind(p.kind));
    if (p.icon !== undefined) losses.add(convertTexts().toSequence.icons);
    statusLoss(p.status, losses);
    const id = ids.get(p.id);
    return `${p.kind === 'actor' ? 'actor' : 'participant'} ${id}${p.label === id ? '' : ` as ${text(p.label)}`}`;
  };
  const out = ['sequenceDiagram'];
  if (spec.title !== undefined) out.push(`${indent(1)}title ${plain(spec.title)}`);
  if (spec.autonumber) out.push(`${indent(1)}autonumber`);
  for (const p of spec.participants) if (!later.has(p.id)) out.push(`${indent(1)}${declare(p)}`);
  const first = spec.participants[0]?.id ?? '';
  const last = spec.participants.at(-1)?.id ?? first;

  const message = (m: SeqMessage, depth: number): void => {
    const pad = indent(depth);
    statusLoss(m.status, losses);
    const created = byId.get(m.to);
    if (m.kind === 'create' && later.has(m.to) && created) {
      out.push(`${pad}create ${declare(created)}`);
      later.delete(m.to);
    }
    if (m.kind === 'destroy') out.push(`${pad}destroy ${ids.get(m.to)}`);
    const marker = m.activate ? '+' : m.deactivate ? '-' : '';
    out.push(`${pad}${ids.get(m.from)}${ARROW[m.kind]}${marker}${ids.get(m.to)}: ${text(m.label)}`);
    if (m.activate && m.deactivate) out.push(`${pad}deactivate ${ids.get(m.from)}`);
  };

  const steps = (list: SeqStep[], depth: number): void => {
    const pad = indent(depth);
    for (const s of list) {
      if (isBlock(s)) {
        out.push(`${pad}${s.block}${s.label ? ` ${text(s.label)}` : ''}`);
        steps(s.steps, depth + 1);
        const word = ELSE_WORD[s.block];
        for (const branch of s.else) {
          if (word) out.push(`${pad}${word}${branch.label ? ` ${text(branch.label)}` : ''}`);
          else losses.add(convertTexts().toSequence.branches(s.block));
          steps(branch.steps, depth + 1);
        }
        out.push(`${pad}end`);
      } else if (isMessage(s)) message(s, depth);
      else if ('note' in s) {
        const where = s.side === 'over' ? `over ${s.over.map((p) => ids.get(p)).join(',')}` : `${s.side} of ${ids.get(s.over[0] ?? first)}`;
        out.push(`${pad}Note ${where}: ${text(s.note)}`);
      } else {
        losses.add(convertTexts().toSequence.dividers);
        out.push(`${pad}Note over ${ids.get(first)}${last !== first ? `,${ids.get(last)}` : ''}: ${text(s.divider)}`);
      }
    }
  };
  steps(spec.steps, 1);
  ids.report(losses);
  return joinLines(out);
}
