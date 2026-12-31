import type { ArrowMotion, ArrowSpeed, Travel } from 'oak-format/engine/model/kinds.js';
import type { Json } from 'oak-format/engine/model/model.js';
import type { AnimatedRole } from 'oak-format/engine/model/look/animated.js';
import { isOwnMotion } from 'oak-format/engine/model/look/table.js';
import { paintOf } from 'oak-format/engine/model/look/resolve.js';
import { periodMs, type Moving } from 'oak-format/engine/motion/own.js';
import { motionIsFull, useUi } from '../../store/ui';
import { openData } from '../data/store';
import { useDefinitions } from '../styles/look';
import { LookNote } from '../styles/LookNote';
import { offeredNames } from '../styles/seen';
import { Button } from '../ui/Button';
import { DefinitionSelect } from './DefinitionSelect';
import { FieldControl } from './FieldControl';
import { EVERY_FIELD } from './fields';
import { Section } from './InspectorParts';
import { fieldSetter, setterFor, type LookTarget } from './look-target';
import { OwnMotionField } from './OwnMotionField';
import { MotionPreview, SpeedPreview, TravelPreview } from './StylePreview';
import { oneOf, Row, ToggleGroup } from './ToggleGroup';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const MOTIONS: Readonly<Record<ArrowMotion, string>> = texts.motion.motions;
const SPEEDS: Readonly<Record<ArrowSpeed, string>> = texts.motion.speeds;
const TRAVELS: Readonly<Record<Travel, string>> = texts.motion.travels;

const SAMPLE_PATH = 'M6 14H226';

/** Where the dashes and the dot are along one turn, for each way they go. */
const WAYS: Readonly<Record<Travel, { dashes: string; dot: string }>> = {
  forward: { dashes: '18;0', dot: '0;1' },
  back: { dashes: '0;18', dot: '1;0' },
  both: { dashes: '54;0;54', dot: '0;1;0' },
};

interface MotionSampleProps {
  motion: ArrowMotion;
  speed: ArrowSpeed;
  travel: Travel;
  /** A packet goes along the line. */
  carries: boolean;
  /** The colour of the packet; the one of the line when it has none. */
  color: string | undefined;
}

/** The line as it will move, or still when the interface has reduced motion. */
function MotionSample({ motion, speed, travel, carries, color }: MotionSampleProps) {
  const moving = motionIsFull(useUi((s) => s.motion));
  const turnOf = (moves: Moving) => ({ dur: `${periodMs({ motion: moves, speed, ...(travel === 'forward' ? {} : { travel }) })}ms`, repeatCount: 'indefinite' });
  const loop = motion === 'none' ? undefined : turnOf(motion);
  const { dashes, dot } = WAYS[travel];
  return (
    <svg
      key={`${motion} ${speed} ${travel} ${carries}`}
      role="img"
      aria-label={`${texts.motion.sample}: ${MOTIONS[motion].toLowerCase()}, ${SPEEDS[speed].toLowerCase()}`}
      data-motion={motion}
      data-speed={speed}
      data-travel={travel}
      viewBox="0 0 240 28"
      className="col-span-2 h-7 w-full rounded border border-line bg-soft text-blue"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {motion === 'glow' && (
        <path d={SAMPLE_PATH} strokeWidth="8" opacity=".35">
          {moving && <animate attributeName="opacity" values="0;.5;0" {...loop} />}
        </path>
      )}
      <path d={SAMPLE_PATH} />
      {motion === 'dashes' && (
        <path d={SAMPLE_PATH} className="stroke-brand" strokeWidth="2.4" strokeDasharray="8 10">
          {moving && <animate attributeName="stroke-dashoffset" values={dashes} {...loop} />}
        </path>
      )}
      <path d="M226 9L234 14L226 19" />
      {(motion === 'dot' || carries) && (
        <circle data-carries={carries || undefined} cx={moving ? 0 : 116} cy={moving ? 0 : 14} r={carries ? 6 : 4} fill={(carries && color) || 'currentColor'} stroke="none">
          {moving && <animateMotion path={SAMPLE_PATH} calcMode="linear" keyPoints={dot} keyTimes={travel === 'both' ? '0;.5;1' : '0;1'} {...turnOf('dot')} />}
        </circle>
      )}
    </svg>
  );
}

const MOTION_KEYS = ['motion', 'speed', 'travel', 'carry', 'every'] as const;
type MotionKey = (typeof MOTION_KEYS)[number];

interface MotionSectionProps extends LookTarget {
  /** A connection can always carry a packet; a free arrow cannot. */
  carries?: boolean;
  /** The kinds of pieces that get it; a style with a name does not say them. */
  roles?: readonly AnimatedRole[];
  /** It is the look of a style, where any value can be taken out. */
  inStyle?: boolean;
}

/** How a connection or a free arrow moves, how fast, which way and what it carries, with a live sample. */
export function MotionSection({ ids, objs, inherited, set = setterFor(ids), definitions, roles, carries = false, inStyle = false }: MotionSectionProps) {
  const seen = useDefinitions();
  const first = objs[0];
  if (!first) return null;
  const { packets = {}, colors } = definitions ?? seen;
  const shown = (key: MotionKey): Json | undefined => first[key] ?? inherited?.[key]?.value;
  const implied = (key: MotionKey): boolean => first[key] === undefined;
  /** Only what is there is taken out: a free arrow has no `carry` to lose. */
  const without = (...keys: MotionKey[]): Record<string, null> => Object.fromEntries(keys.filter((key) => objs.some((o) => o[key] !== undefined)).map((key) => [key, null]));
  const note = (key: MotionKey, field: string) => inherited?.[key] && <LookNote field={field} own={!implied(key)} inherited={inherited[key]} onClear={() => void set({ [key]: null })} />;
  const played = shown('motion');
  const own = isOwnMotion(played);
  const motion = oneOf(MOTIONS, played);
  const speed = oneOf(SPEEDS, shown('speed'));
  const travel = oneOf(TRAVELS, shown('travel'));
  const carried = carries ? shown('carry') : undefined;
  const carry = typeof carried === 'string' ? carried : undefined;
  const packet = carry === undefined ? undefined : packets[carry];
  const goes = motion === 'dashes' || motion === 'dot' || carry !== undefined;
  const touched = objs.some((o) => MOTION_KEYS.some((key) => o[key] !== undefined));
  return (
    <Section id="motion" title={texts.motion.title}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        <Row title={texts.motion.motion} note={!own && note('motion', texts.motion.motion)}>
          <ToggleGroup
            label={texts.motion.motion}
            options={MOTIONS}
            glyph={(v) => <MotionPreview value={v} />}
            value={motion}
            implied={implied('motion')}
            onChange={(v) => void set({ ...(v === 'dot' ? without('carry', 'every') : {}), motion: v ?? null })}
            captions
          />
        </Row>
        <OwnMotionField
          value={played}
          roles={roles}
          note={own && note('motion', texts.motion.own)}
          definitions={definitions}
          onChange={(name) => void set({ ...(name === undefined ? {} : without('speed')), motion: name ?? null })}
        />
        {carries && (
          <DefinitionSelect
            id="f-carry"
            label={texts.motion.carry}
            note={note('carry', texts.motion.carry)}
            names={offeredNames(packets, carry).map((name) => {
              const label = packets[name]?.label;
              return { value: name, label: label ? `${label} (${name})` : name };
            })}
            value={carry}
            blank={texts.motion.carryNone}
            empty={texts.motion.carryHint}
            missing={texts.motion.carryMissing}
            see={texts.motion.seePackets}
            onSee={() => openData('packet')}
            onChange={(name) => void set({ ...(name === undefined ? without('every') : first.motion === 'dot' ? without('motion') : {}), carry: name ?? null })}
          />
        )}
        {carries && <FieldControl def={EVERY_FIELD} obj={first} vocab={undefined} refs={[]} inherited={inherited} inStyle={inStyle} set={fieldSetter(set)} rename={() => undefined} />}
        {!own && (
          <Row title={texts.motion.speed} note={note('speed', texts.motion.speed)}>
            <ToggleGroup label={texts.motion.speed} options={SPEEDS} glyph={(v) => <SpeedPreview value={v} />} value={speed} implied={implied('speed')} onChange={(v) => void set({ speed: v ?? null })} captions />
          </Row>
        )}
        {goes && (
          <Row title={texts.motion.travel} note={note('travel', texts.motion.travel)}>
            <ToggleGroup label={texts.motion.travel} options={TRAVELS} glyph={(v) => <TravelPreview value={v} />} value={travel ?? 'forward'} implied={implied('travel')} onChange={(v) => void set({ travel: v ?? null })} captions />
          </Row>
        )}
        <MotionSample motion={motion ?? 'none'} speed={speed ?? 'normal'} travel={(goes && travel) || 'forward'} carries={carry !== undefined} color={paintOf('fill', packet?.color ?? '', colors)} />
      </div>
      <Button className="mt-2.5" aria-label={texts.motion.reset} disabled={!touched} onClick={() => void set({ motion: null, speed: null, travel: null, ...without('carry', 'every') })}>
        {texts.common.reset}
      </Button>
    </Section>
  );
}
