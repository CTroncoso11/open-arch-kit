import { useEffect, useRef, type RefObject } from 'react';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { islePlayerTexts } from '../../../../../src/i18n/isle-player.ts';
import { MOTION_PRESETS } from '../../../api/client';
import { useActions } from '../../shell/actions/catalog';
import { Glyph } from '../../ui/Glyph';
import { ActionButton, controlClass, IsleLine } from '../../ui/Isle';
import { useDockShape } from './dock-shape';
import { focusOpener } from './opener';
import { PlaybackControls } from './PlaybackControls';
import { MOTION_HINTS } from './presets';
import { useStepLabels } from './step-labels';
import { SPEEDS, usePlayer } from './store';

/** Who writes the code sees it play without leaving the text: a phone would take its keyboard away. */
const isCoding = (): boolean => document.activeElement?.closest('[data-keeps-keyboard]') != null;

/** The player takes the keyboard when it opens, keeps it from the page inside, and gives it back when it closes. */
function usePlayerFocus(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!isCoding()) root.current?.focus({ preventScroll: true });
    const reclaim = (): void => {
      setTimeout(() => {
        if (document.activeElement instanceof HTMLIFrameElement) root.current?.focus({ preventScroll: true });
      });
    };
    window.addEventListener('blur', reclaim);
    return () => {
      window.removeEventListener('blur', reclaim);
      // The dock has its other controls after this turn.
      queueMicrotask(focusOpener);
    };
  }, [root]);
}

/** How it plays, again from the start, and the panel with the steps. */
function Ways() {
  const actions = useActions();
  const from = usePlayer((s) => s.from);
  const loading = usePlayer((s) => s.loading);
  const chosen = usePlayer((s) => (s.isTrying ? 'touch' : s.preset));
  const { repeat } = usePlayer.getState();
  const ways = useRef<HTMLDivElement>(null);
  const texts = islePlayerTexts();
  const { steps } = actions;

  useEffect(() => {
    ways.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [chosen]);

  return (
    <>
      <span className="contents max-sm:hidden">
        <IsleLine />
      </span>
      <div ref={ways} role="group" aria-label={canvasTexts().player.animation} className="flex flex-none items-center gap-0.5">
        {MOTION_PRESETS.map((id) => {
          const action = actions[id];
          // The step that it started from stays when the way of playing changes.
          return <ActionButton key={id} action={{ ...action, run: () => usePlayer.getState().play(id, from) }} surface="dock" data-tip={`${action.name}: ${MOTION_HINTS[id]}`} aria-description={MOTION_HINTS[id]} />;
        })}
        <ActionButton action={actions.touch} surface="dock" />
      </div>
      <span className="contents max-sm:hidden">
        <IsleLine />
      </span>
      <ActionButton action={steps} surface="dock" highlighted className={steps.on ? 'bg-on-bar/20' : ''} />
      <button type="button" aria-label={texts.repeat} data-tip={texts.repeat} disabled={loading} onClick={repeat} className={controlClass('dock')}>
        <Glyph name="repeat" />
      </button>
    </>
  );
}

function SpeedButton() {
  const speed = usePlayer((s) => s.speed);
  const texts = islePlayerTexts();
  const name = texts.speed(texts.times(speed));
  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
  return (
    <button type="button" aria-label={name} data-tip={name} onClick={() => usePlayer.getState().setSpeed(next)} className={controlClass('dock', false, 'px-1 tabular-nums')}>
      {texts.times(speed)}
    </button>
  );
}

function CloseButton() {
  const { closeLabel } = canvasTexts().player;
  return (
    <button type="button" aria-label={closeLabel} data-tip={closeLabel} data-tip-keys="Esc" onClick={() => usePlayer.getState().close()} className={controlClass('dock')}>
      <Glyph name="close" />
    </button>
  );
}

const WAYS = <Ways />;
const SPEED = <SpeedButton />;
const CLOSE = <CloseButton />;

/** What the dock shows while something plays. */
export function PlayerDock() {
  const root = useRef<HTMLDivElement>(null);
  const { rows, isTiny, width } = useDockShape();
  const preset = usePlayer((s) => s.preset);
  const isTrying = usePlayer((s) => s.isTrying);
  const playback = usePlayer((s) => s.playback);
  const played = usePlayer((s) => s.played);
  const loading = usePlayer((s) => s.loading);
  const { touch } = useActions();
  const labels = useStepLabels(preset, played?.isOwn ? played.timeline : undefined);
  // A drawing that can be touched counts its time with a clock of its own.
  const hasSpeed = played?.hasSpeed ?? touch.hidden === true;
  usePlayerFocus(root);

  return (
    <PlaybackControls
      root={root}
      playback={playback}
      timeline={played?.timeline}
      labels={labels}
      idle={isTrying ? touch.name : ''}
      busy={loading}
      rows={rows}
      isTiny={isTiny}
      width={width}
      speed={hasSpeed && SPEED}
      more={WAYS}
      close={CLOSE}
    />
  );
}
