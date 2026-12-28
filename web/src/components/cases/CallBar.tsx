import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { useUi } from '../../store/ui';
import { PieceList } from '../canvas/player/PieceList';
import { useKeysFirst, useMarks, usePressed } from '../canvas/player/pick-hooks';
import { outlineTargets, targetsOf } from '../canvas/player/targets';
import { useTimeline } from '../canvas/player/timeline-store';
import { usePieces } from '../canvas/player/usePieces';
import { Chip } from '../ui/Chip';
import { PickIsle } from '../ui/PickIsle';
import { setHow, touchConnection, useOpenTrace } from './trace-edit';
import { callAt, connectionOf, connectionsIn, tracesIn, walkCalls } from './trace-tree';

interface Pair {
  from: string;
  to: string;
}

/** Every connection in a list, for who does not touch the drawing: those of who was called last go first. */
function CallList({ caller, say }: { caller: string | undefined; say: (pair: Pair) => string }) {
  const { pickList } = casesPanelTexts().traces;
  const connections = connectionsIn(usePieces().doc);
  const sorted = [...connections.filter(({ from }) => from === caller), ...connections.filter(({ from }) => from !== caller)];
  return (
    <PieceList
      label={pickList}
      options={sorted.map((pair) => ({ value: String(pair.index), label: say(pair) }))}
      onPick={(value) => {
        const found = connections.find(({ index }) => String(index) === value);
        if (found) touchConnection(found.from, found.to);
      }}
    />
  );
}

const close = (): void => useTimeline.getState().ask(undefined);

/** Under the canvas while a person touches the connections of a trace: each one is written at once, so the bars grow with it. */
export function CallBar() {
  const t = casesPanelTexts().traces;
  const { doc, index, names } = usePieces();
  const { at, near, how } = useOpenTrace();
  const calls = useMemo(() => (at === undefined ? undefined : tracesIn(doc)[at]?.calls) ?? [], [doc, at]);
  /** The box that was touched, while the one that it calls is missing. */
  const [caller, setCaller] = useState<string>();
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (at === undefined) close();
  }, [at]);
  usePressed(bar, (pressed) => {
    const target = targetsOf(doc, pressed, index).at(-1);
    if (target === undefined) return useUi.getState().notify(t.notHere, 'bad');
    if (typeof target !== 'string') {
      setCaller(undefined);
      touchConnection(target.from, target.to);
      return;
    }
    const joined = caller === undefined ? undefined : connectionOf(connectionsIn(doc), caller, target);
    if (joined) touchConnection(joined.from, joined.to);
    setCaller(target);
  });

  useMarks(
    useCallback((svg: SVGSVGElement) => outlineTargets(svg, [...walkCalls(calls).map(({ call: { from, to } }) => ({ from, to })), ...(caller === undefined ? [] : [caller])], index), [calls, caller, index]),
    (svg) => outlineTargets(svg, [], index),
  );
  useKeysFirst((e) => {
    if (e.key !== 'Escape') return false;
    close();
    return true;
  });

  const placed = walkCalls(calls);
  const last = near ? callAt(calls, near) : placed.at(-1)?.call;
  const say = ({ from, to }: Pair): string => t.link(names.piece(from), names.piece(to));
  const isTogether = how === 'together';
  return (
    <PickIsle ref={bar} aria-label={t.bar}>
      <p role="status" className="m-0 min-w-0 flex-[1_1_130px] leading-tight">
        <b className="block">{caller === undefined ? t.barText : t.barFrom(names.piece(caller))}</b>
        {last && (
          <span className="mt-0.5 line-clamp-2 text-[12px] text-muted">
            {t.picked(placed.length)}. {isTogether ? t.togetherWith(say(last)) : t.after(say(last))}
          </span>
        )}
      </p>
      <div className="flex flex-none items-center gap-1.5">
        <CallList caller={isTogether ? last?.from : last?.to} say={say} />
        {last && (
          <Chip on={isTogether} aria-pressed={isTogether} onClick={() => setHow(isTogether ? 'after' : 'together')}>
            {t.together}
          </Chip>
        )}
        <Chip on glyph="check" onClick={close}>
          {t.done}
        </Chip>
      </div>
    </PickIsle>
  );
}
