import { useId } from 'react';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { READY_MOTIONS } from '../../../../src/model/scene/ready/index.ts';
import { useInSight } from '../../hooks/useInSight';
import { MotionSample } from '../motion/MotionSample';
import { MINIS, miniCss, toneOf, type Mini } from './mini-scenes';
import { READY_ITEMS, type ReadyGroup, type ReadyItem, type ReadyPick } from './pieces';

const t = readyPanelTexts();
const PAPER = 'w-full flex-none rounded-sm border border-line bg-[#fff]';
const APPEARS: MotionDefinition = { durationMs: 1400, frames: [{ at: 0, scale: 0, opacity: 0 }, { at: 40, scale: 1, opacity: 1, ease: 'back' }, { at: 100, scale: 1, opacity: 1 }] };
const SPARKS = 10;

function MiniScene({ mini, playing }: { mini: Mini; playing: boolean }) {
  const name = `oak-mini-${useId().replace(/\W/g, '')}`;
  return (
    <svg viewBox="0 0 96 56" aria-hidden data-playing={playing} className={`h-14 overflow-hidden ${PAPER}`}>
      {playing && <style>{miniCss(mini, name)}</style>}
      {mini.lines.map(([from, to]) => (
        <line key={`${from}-${to}`} x1={mini.boxes[from]?.[0]} y1={mini.boxes[from]?.[1]} x2={mini.boxes[to]?.[0]} y2={mini.boxes[to]?.[1]} stroke="#c9a68c" strokeWidth="1.4" />
      ))}
      {mini.boxes.map(([x, y], i) => (
        <rect key={i} className={playing ? `${name}-b${i}` : undefined} x={x - 10} y={y - 7} width="20" height="14" rx="3" fill="#fff" stroke="#7a3b1c" strokeWidth="1.5" />
      ))}
      {playing && mini.hops.map(({ from, tone }, i) => <circle key={i} className={`${name}-h${i}`} cx={mini.boxes[from]?.[0]} cy={mini.boxes[from]?.[1]} r="3.4" fill={toneOf(tone)} />)}
    </svg>
  );
}

/** What the sample of an animation does not draw: the sparks that leave the box. */
function Sparks({ ms }: { ms: number }) {
  const name = `oak-sparks-${useId().replace(/\W/g, '')}`;
  return (
    <svg viewBox="0 0 96 64" aria-hidden className="pointer-events-none absolute inset-0 h-14 w-full">
      <style>{`@keyframes ${name}{0%,30%{translate:0 0;opacity:0}34%{opacity:1}85%,100%{translate:var(--to);opacity:0}}.${name}{animation:${name} ${ms}ms ease-out infinite both}`}</style>
      {Array.from({ length: SPARKS }, (_, i) => {
        const turn = (i / SPARKS) * 2 * Math.PI;
        return <circle key={i} className={name} cx="48" cy="32" r="2.4" fill={i % 2 === 0 ? '#ed5119' : '#ffb347'} style={{ '--to': `${Math.round(Math.cos(turn) * 40)}px ${Math.round(Math.sin(turn) * 28)}px` } as Record<string, string>} />;
      })}
    </svg>
  );
}

function Picture({ item: { kind, id }, playing }: { item: ReadyItem; playing: boolean }) {
  const mini = Object.hasOwn(MINIS, id) ? MINIS[id] : undefined;
  if (mini && (kind === 'scene' || kind === 'case')) return <MiniScene mini={mini} playing={playing} />;
  const motion = Object.hasOwn(READY_MOTIONS, id) ? READY_MOTIONS[id]?.definition : APPEARS;
  return (
    <span className="relative block w-full">
      <MotionSample motion={motion ?? APPEARS} playing={playing} className="h-14 w-full" />
      {playing && motion?.burst !== undefined && <Sparks ms={motion.durationMs} />}
    </span>
  );
}

function ReadyCard({ item, chosen, onPick }: { item: ReadyItem; chosen: boolean; onPick: () => void }) {
  const { ref, playing } = useInSight<HTMLButtonElement>();
  const small = item.kind === 'motion';
  return (
    <button
      ref={ref}
      type="button"
      data-ready={item.id}
      aria-pressed={chosen}
      aria-label={t.card(item.name, item.about)}
      title={small ? item.about : undefined}
      onClick={onPick}
      className={`flex min-w-0 cursor-pointer flex-col items-stretch gap-1 rounded border bg-white p-1.5 text-left transition-colors hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${chosen ? 'border-action shadow-[inset_0_0_0_1px_var(--color-action)]' : 'border-line'}`}
    >
      <Picture item={item} playing={playing} />
      <b className={`text-xs leading-4 text-navy ${small ? 'grow content-center text-center font-semibold' : ''}`}>{item.name}</b>
      {!small && <span className="text-[11px] leading-4 text-muted">{item.about}</span>}
    </button>
  );
}

/** The pieces of one group. Each one moves while it is in sight. */
export function ReadyCards({ group, picked, onPick }: { group: ReadyGroup; picked: ReadyPick | undefined; onPick: (item: ReadyItem) => void }) {
  return (
    <div role="group" aria-label={t.group[group]} className={`grid gap-1.5 ${group === 'motion' ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {READY_ITEMS[group].map((item) => (
        <ReadyCard key={item.id} item={item} chosen={picked?.id === item.id && picked.kind === item.kind} onPick={() => onPick(item)} />
      ))}
    </div>
  );
}
