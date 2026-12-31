import type { ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { isSeenIn, type AnimatedRole } from 'oak-format/engine/model/look/animated.js';
import { isOwnMotion } from 'oak-format/engine/model/look/table.js';
import type { Json } from 'oak-format/engine/model/model.js';
import { useMotionPanel } from '../motion/store';
import { useDefinitions } from '../styles/look';
import { LookNote } from '../styles/LookNote';
import { offeredNames } from '../styles/seen';
import { Button } from '../ui/Button';
import { DefinitionSelect } from './DefinitionSelect';
import { Section } from './InspectorParts';
import { setterFor, type LookTarget } from './look-target';

const texts = inspectorTexts();

interface OwnMotionFieldProps {
  value: Json | undefined;
  /** The kinds of pieces that get it; a style with a name does not say them. */
  roles?: readonly AnimatedRole[];
  /** Whether `none` can be chosen here: the piece stays still although a style moves it. */
  still?: boolean;
  note?: ReactNode;
  definitions?: LookTarget['definitions'];
  onChange: (name: string | undefined) => void;
}

/** The animation of the file that a piece plays without end. */
export function OwnMotionField({ value, roles = [], still = false, note, definitions, onChange }: OwnMotionFieldProps) {
  const seen = useDefinitions();
  const { motions = {} } = definitions ?? seen;
  const known = still && value === 'none' ? value : undefined;
  return (
    <DefinitionSelect
      id="f-ownMotion"
      label={texts.motion.own}
      note={note}
      names={offeredNames(motions, value).map((name) => {
        const disabled = !roles.every((role) => isSeenIn(role, motions[name]?.frames ?? []));
        return { value: name, label: disabled ? texts.motion.ownUnseen(name) : name, disabled };
      })}
      others={still ? [{ value: 'none', label: texts.motion.ownStill }] : []}
      value={isOwnMotion(value) ? value : known}
      blank={texts.motion.ownNone}
      empty={texts.motion.ownHint}
      missing={texts.motion.ownMissing}
      see={texts.motion.seeMotions}
      onSee={() => useMotionPanel.getState().setOpen(true)}
      onChange={onChange}
    />
  );
}

/** How a box or a free shape moves by itself. */
export function BoxMotionSection({ ids, objs, inherited, set = setterFor(ids), definitions, roles }: LookTarget & Pick<OwnMotionFieldProps, 'roles'>) {
  const first = objs[0];
  if (!first) return null;
  const from = inherited?.motion;
  const own = first.motion !== undefined;
  const change = (name: string | undefined): void => void set({ motion: name ?? null });
  return (
    <Section id="motion" title={texts.motion.title}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        <OwnMotionField
          value={first.motion ?? from?.value}
          roles={roles}
          still={from !== undefined || first.motion === 'none'}
          note={from && <LookNote field={texts.motion.own} own={own} inherited={from} onClear={() => change(undefined)} />}
          definitions={definitions}
          onChange={change}
        />
      </div>
      <Button className="mt-2.5" aria-label={texts.motion.reset} disabled={!objs.some((o) => o.motion !== undefined)} onClick={() => change(undefined)}>
        {texts.common.reset}
      </Button>
    </Section>
  );
}
