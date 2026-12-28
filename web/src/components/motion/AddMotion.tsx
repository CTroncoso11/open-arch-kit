import { useState } from 'react';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { LevelPicker } from '../styles/LevelPicker';
import type { PanelLevel, StyleLevel } from '../styles/look';
import { NameForm } from '../styles/NameForm';
import { useReturnFocus } from '../styles/useReturnFocus';
import { Button } from '../ui/Button';
import { useInSight } from '../../hooks/useInSight';
import { EXAMPLES, FIRST_MOTION, type MotionExample } from './examples';
import { defineMotion, finalMotion, freeName, isMotionTaken } from './motions';
import { MotionSample } from './MotionSample';
import { useMotionPanel } from './store';

const t = motionPanelTexts();
const NO_COLORS = {};

function ExampleButton({ example: { name, about, motion }, onPick }: { example: MotionExample; onPick: () => void }) {
  const { ref, playing } = useInSight<HTMLButtonElement>();
  return (
    <Button ref={ref} aria-label={t.useExample(name, about)} onClick={onPick} className="h-auto! justify-start gap-2 px-1.5! py-1 text-left whitespace-normal!">
      <MotionSample motion={finalMotion(motion, NO_COLORS)} playing={playing} />
      <span className="flex min-w-0 flex-col">
        <b className="text-navy">{name}</b>
        <span className="text-[11px] leading-4 text-muted">{about}</span>
      </span>
    </Button>
  );
}

/** A new animation: one with a name that grows, to change it, or a ready one. `paged`: it can be of one page or of all. */
export function AddMotion({ levels, paged }: { levels: readonly PanelLevel[]; paged: boolean }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<StyleLevel>(paged ? 'page' : 'file');
  const button = useReturnFocus(open);
  const add = (name: string, motion: MotionDefinition): void => {
    if (!defineMotion({ action: 'set', name, ...motion, ...(paged ? { level } : {}) }).changed) return;
    setOpen(false);
    useMotionPanel.getState().edit({ name, level });
  };
  if (!open) {
    return (
      <Button ref={button} variant="primary" className="w-full" onClick={() => setOpen(true)}>
        {t.add}
      </Button>
    );
  }
  return (
    <NameForm
      label={t.name}
      placeholder={t.namePlaceholder}
      isTaken={(name) => isMotionTaken(levels, name)}
      onSave={(name) => add(name, FIRST_MOTION)}
      onCancel={() => setOpen(false)}
      more={
        <div role="group" aria-labelledby="motion-examples" className="flex flex-col gap-1.5 border-t border-line pt-2">
          <span id="motion-examples" className="text-[11px] leading-4 text-muted">
            {t.examplesFor}
          </span>
          {EXAMPLES.map((example) => (
            <ExampleButton key={example.name} example={example} onPick={() => add(freeName(levels, example.name), example.motion)} />
          ))}
        </div>
      }
    >
      {paged && <LevelPicker value={level} onChange={setLevel} />}
    </NameForm>
  );
}
