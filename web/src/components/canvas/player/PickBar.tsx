import { useCallback, useMemo, useRef, useState } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import type { ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { useUi } from '../../../store/ui';
import { CallBar } from '../../cases/CallBar';
import { Chip } from '../../ui/Chip';
import { PickIsle } from '../../ui/PickIsle';
import { useKeysFirst, useMarks, usePressed } from './pick-hooks';
import { PieceList } from './PieceList';
import { StepPicker } from './StepPicker';
import { fits, nextStops, outlineTargets, pieceOptions, targetOf, targetsOf, toggled, wayWith } from './targets';
import { useTimeline, type PiecePick } from './timeline-store';
import { usePieces } from './usePieces';

const texts = animationTexts().actions.pick;

export function PickBar() {
  const pick = useTimeline((s) => s.pick);
  if (!pick) return null;
  switch (pick.want) {
    case 'calls':
      return <CallBar />;
    case 'steps':
      return <StepPicker />;
    default:
      return <Picking pick={pick} />;
  }
}

/** Under the canvas, in the place of the timeline, while an action asks for its pieces, so it never covers one of them: what to press, what is picked already, and a list for who uses the keyboard. */
function Picking({ pick }: { pick: PiecePick }) {
  const { doc, index, names } = usePieces();
  const { want } = pick;
  const isOne = want === 'one' || want === 'text' || want === 'box';
  const [found, setFound] = useState<readonly ActionTarget[]>(pick.start ?? []);

  const end = (result: readonly ActionTarget[]): void => {
    useTimeline.getState().ask(undefined);
    if (result.length > 0) pick.onDone(result);
  };
  const enough = want === 'way' ? found.length > 1 : found.length > 0;
  const take = (target: ActionTarget): void => {
    if (!fits(want, target, index)) return useUi.getState().notify(texts.notHere, 'bad');
    if (isOne) return end([target]);
    if (want === 'many') return setFound(toggled(found, target));
    const way = wayWith(found.filter((id) => typeof id === 'string'), target, index);
    if ('from' in way) useUi.getState().notify(texts.noEdge(names.piece(way.from), names.piece(way.to)), 'bad');
    else setFound(way);
  };

  const bar = useRef<HTMLDivElement>(null);
  usePressed(bar, (pressed) => {
    const target = targetsOf(doc, pressed, index).at(-1);
    if (target === undefined) useUi.getState().notify(texts.notHere, 'bad');
    else take(target);
  });

  const outlined = useMemo(() => (want === 'way' ? [...found, ...found.slice(1).flatMap((to, i) => (typeof to === 'string' && typeof found[i] === 'string' ? [{ from: found[i], to }] : []))] : found), [found, want]);
  useMarks(
    useCallback((svg) => outlineTargets(svg, outlined, index), [outlined, index]),
    (svg) => outlineTargets(svg, [], index),
  );
  useKeysFirst((e) => {
    const onControl = e.target instanceof Element && e.target.closest('button,select,input,textarea') !== null;
    if (e.key !== 'Escape' && !(e.key === 'Enter' && enough && !onControl)) return false;
    end(e.key === 'Escape' ? [] : found);
    return true;
  });

  const last = found.at(-1);
  // Only a way has other options after each pick.
  const from = want === 'way' && typeof last === 'string' ? last : undefined;
  const options = useMemo(
    () => (from === undefined ? pieceOptions(doc, index, names).filter(({ value }) => fits(want, targetOf(value), index)) : nextStops(doc, index, from).map((id) => ({ value: JSON.stringify(id), label: names.piece(id) }))),
    [doc, index, names, want, from],
  );
  return (
    <PickIsle ref={bar} aria-label={texts.label}>
      <p role="status" className="m-0 min-w-0 flex-[1_1_130px] leading-tight">
        <b className="block">{want === 'way' ? texts.send : isOne ? texts.one : texts.many}</b>
        {found.length > 0 && <span className="mt-0.5 line-clamp-2 text-muted">{found.map(names.target).join(want === 'way' ? ' → ' : ', ')}</span>}
      </p>
      <div className="flex flex-none items-center gap-1.5">
        <PieceList label={texts.list} options={options} onPick={(value) => take(targetOf(value))} />
        <Chip onClick={() => end([])}>{texts.cancel}</Chip>
        {!isOne && (
          <Chip on glyph="check" disabled={!enough} onClick={() => end(found)}>
            {texts.done}
          </Chip>
        )}
      </div>
    </PickIsle>
  );
}
