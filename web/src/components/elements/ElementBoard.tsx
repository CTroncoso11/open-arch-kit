import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react';
import type { Part, Parts } from 'oak-format/engine/model/four/parts.js';
import type { Point } from 'oak-format/engine/model/model.js';
import { growsBack, movedPart, pickedPart, portSpot, resizedPart } from '../../../../src/elements/element.ts';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import type { HistoryMode } from '../../store/doc';
import { boxIn, framed, type SvgBox } from './element-svg';
import { SEL } from '../canvas/svg-names';

const { editor: texts, sampleFailed } = elementsTexts();

/** How near the drawing can be, and what is free around it, in px of the screen. */
const NEAREST = 3;
const MARGIN = 70;
const GRIP = 'absolute size-3 rounded-full border-2 border-brand bg-white pointer-coarse:size-5';
const STEPS: Readonly<Record<string, Point>> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

const drawnPart = (root: ParentNode, name: string): SVGGElement | null => root.querySelector<SVGGElement>(`${SEL.part}[data-part="${CSS.escape(name)}"], ${SEL.part}[data-port="${CSS.escape(name)}"]`);

/** Where each part was drawn. One that shows nothing here has no box. */
function partBoxes(root: ParentNode, names: readonly string[]): Record<string, SvgBox> {
  return Object.fromEntries(
    names.flatMap((name): [string, SvgBox][] => {
      const g = drawnPart(root, name);
      if (!g || typeof g.getBBox !== 'function') return [];
      const { x, y, width: w, height: h } = g.getBBox();
      return [[name, { x, y, w, h }]];
    }),
  );
}

type Drag = { kind: 'move'; names: readonly string[]; at: Point; by: Point } | { kind: 'size'; name: string; at: Point; by: Point } | { kind: 'whole'; at: Point; by: Point };

interface ElementBoardProps {
  svg: string | undefined;
  error: string | undefined;
  parts: Parts;
  chosen: readonly string[];
  onChoose: (names: readonly string[]) => void;
  /** The parts that changed, by their names. */
  onParts: (changed: Parts, mode?: HistoryMode) => void;
  onRemove: (names: readonly string[]) => void;
  /** The size of the element after its corner is dragged. */
  onSize: (size: { w: number; h: number }) => void;
}

/** The element in the middle of the view, with something to hold on each part. */
export function ElementBoard({ svg, error, parts, chosen, onChoose, onParts, onRemove, onSize }: ElementBoardProps) {
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 640, h: 400 });
  const [boxes, setBoxes] = useState<Record<string, SvgBox>>({});
  const [drag, setDrag] = useState<Drag>();
  // A press chooses by itself: the focus that comes with it does not choose again.
  const isPressing = useRef(false);
  const whole = svg === undefined ? undefined : boxIn(svg);

  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setRoom({ w: el.clientWidth || 640, h: el.clientHeight || 400 }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const zoom = whole ? Math.max(0.2, Math.min(NEAREST, (room.w - 2 * MARGIN) / whole.w, (room.h - 2 * MARGIN) / whole.h)) : 1;
  const view: SvgBox = whole ? { x: whole.x + whole.w / 2 - room.w / 2 / zoom, y: whole.y + whole.h / 2 - room.h / 2 / zoom, w: room.w / zoom, h: room.h / zoom } : { x: 0, y: 0, ...room };
  const names = Object.keys(parts).join(' ');
  const frame = `${view.x} ${view.y} ${view.w} ${view.h}`;

  useLayoutEffect(() => {
    const el = host.current;
    if (!el || svg === undefined) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    // In a shadow root the colours of the theme go on its host.
    root.innerHTML = `<style>:host{position:absolute;inset:0;display:block}svg{width:100%;height:100%;display:block}</style>${framed(svg, view).replaceAll(':root', ':host')}`;
    setBoxes(partBoxes(root, names.split(' ')));
    // `view` is told by its text: it is another object in each render.
  }, [svg, frame, names]);

  const show = (name: string, by: Point | undefined): void => {
    const g = host.current?.shadowRoot && drawnPart(host.current.shadowRoot, name);
    if (by && (by.x !== 0 || by.y !== 0)) g?.setAttribute('transform', `translate(${by.x} ${by.y})`);
    else g?.removeAttribute('transform');
  };
  const onScreen = (b: SvgBox): { left: number; top: number; width: number; height: number } => ({ left: (b.x - view.x) * zoom, top: (b.y - view.y) * zoom, width: b.w * zoom, height: b.h * zoom });

  /** What the part would be after the drag. */
  const dragged = (name: string, part: Part, kind: 'move' | 'size', by: Point): Part => {
    // A part that shows nothing here has no box, and it still goes with its group.
    if (kind === 'move' && part.kind !== 'port') return movedPart(part, by);
    const box = boxes[name];
    if (!box || !whole) return part;
    if (part.kind === 'port') return { ...part, ...portSpot(whole, { x: box.x + box.w / 2 + by.x, y: box.y + box.h / 2 + by.y }) };
    return resizedPart(part, box, by);
  };

  const moved = (names: readonly string[], by: Point): Parts =>
    Object.fromEntries(
      names.flatMap((name): [string, Part][] => {
        const part = parts[name];
        return part ? [[name, dragged(name, part, 'move', by)]] : [];
      }),
    );

  const hold = (e: Press<HTMLElement>, next: { kind: 'move'; names: readonly string[] } | { kind: 'size'; name: string } | { kind: 'whole' }): void => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ ...next, at: { x: e.clientX, y: e.clientY }, by: { x: 0, y: 0 } });
  };
  const pressGrip = (e: Press<HTMLElement>, next: { kind: 'size'; name: string } | { kind: 'whole' }): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    hold(e, next);
  };
  const pressPart = (e: Press<HTMLElement>, name: string): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    isPressing.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const picked = pickedPart(parts, name, chosen);
    if (e.shiftKey) {
      onChoose(picked.every((one) => chosen.includes(one)) ? chosen.filter((one) => !picked.includes(one)) : [...new Set([...chosen, ...picked])]);
      return;
    }
    const names = chosen.includes(name) ? chosen : picked;
    if (names !== chosen) onChoose(names);
    hold(e, { kind: 'move', names });
  };
  const move = (e: Press<HTMLElement>): void => {
    if (!drag) return;
    const by = { x: (e.clientX - drag.at.x) / zoom, y: (e.clientY - drag.at.y) / zoom };
    setDrag({ ...drag, by });
    if (drag.kind === 'move') for (const name of drag.names) show(name, by);
  };
  const putBack = (): void => {
    if (drag?.kind === 'move') for (const name of drag.names) show(name, undefined);
  };
  const drop = (): void => {
    isPressing.current = false;
    if (!drag) return;
    setDrag(undefined);
    const { by } = drag;
    if (Math.hypot(by.x, by.y) * zoom < 2) return putBack();
    if (drag.kind === 'whole') {
      // It stays in the middle of the view, so it grows to both sides.
      if (whole) onSize({ w: whole.w + 2 * by.x, h: whole.h + 2 * by.y });
      return;
    }
    if (drag.kind === 'move') return onParts(moved(drag.names, by));
    const part = parts[drag.name];
    if (part) onParts({ [drag.name]: dragged(drag.name, part, 'size', by) });
  };
  const cancel = (): void => {
    isPressing.current = false;
    putBack();
    setDrag(undefined);
  };

  const keys = (e: KeyboardEvent, name: string): void => {
    const step = STEPS[e.key];
    const names = chosen.includes(name) ? chosen : [name];
    if (step) {
      e.preventDefault();
      const far = e.shiftKey ? 10 : 1;
      onParts(moved(names, { x: step.x * far, y: step.y * far }), 'coalesce');
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onRemove(names);
    }
  };

  const grips = { onPointerMove: move, onPointerUp: drop, onPointerCancel: cancel };
  const grown = whole && drag?.kind === 'whole' ? { x: whole.x - drag.by.x, y: whole.y - drag.by.y, w: Math.max(20, whole.w + 2 * drag.by.x), h: Math.max(20, whole.h + 2 * drag.by.y) } : whole;
  // The big ones go under, so that each one can be pressed.
  const inOrder = Object.entries(parts).sort(([a], [b]) => (boxes[b] ? boxes[b].w * boxes[b].h : 0) - (boxes[a] ? boxes[a].w * boxes[a].h : 0));

  return (
    <div
      ref={stage}
      role="group"
      aria-label={texts.board}
      onPointerDown={() => onChoose([])}
      className="relative min-h-0 min-w-0 overflow-hidden rounded-2xl border border-line bg-[#fff] bg-[radial-gradient(#d3dcd5_1px,transparent_1px)] bg-size-[18px_18px]"
    >
      <div ref={host} aria-hidden className="pointer-events-none absolute inset-0" />
      {grown && (
        <div aria-hidden style={onScreen(grown)} className={`pointer-events-none absolute ${drag?.kind === 'whole' ? 'rounded border border-dashed border-brand' : ''}`} />
      )}
      {inOrder.map(([name, part]) => {
        const box = boxes[name];
        if (!box) return null;
        const isOn = chosen.includes(name);
        const held = (drag?.kind === 'move' && drag.names.includes(name)) || (drag?.kind === 'size' && drag.name === name) ? drag : undefined;
        const at = onScreen({ ...box, x: box.x + (held?.kind === 'move' ? held.by.x : 0), y: box.y + (held?.kind === 'move' ? held.by.y : 0) });
        const back = growsBack(part);
        return (
          <div key={name} style={{ left: at.left - 4, top: at.top - 4, width: at.width + 8, height: at.height + 8 }} className="absolute">
            <button
              type="button"
              data-part-handle={name}
              aria-label={texts.part(texts.kinds[part.kind], name)}
              title={texts.part(texts.kinds[part.kind], name)}
              aria-pressed={isOn}
              onPointerDown={(e) => pressPart(e, name)}
              onDoubleClick={() => onChoose([name])}
              onFocus={() => !isPressing.current && !isOn && onChoose(pickedPart(parts, name, chosen))}
              onKeyDown={(e) => keys(e, name)}
              {...grips}
              className={`size-full cursor-move touch-none rounded border border-dashed bg-transparent outline-none ${part.kind === 'port' ? 'rounded-full' : ''} ${isOn ? 'border-solid border-brand' : 'border-transparent hover:border-brand focus-visible:border-brand'}`}
            />
            {isOn && chosen.length === 1 && part.kind !== 'port' && (
              <span
                role="presentation"
                title={texts.resize}
                onPointerDown={(e) => pressGrip(e, { kind: 'size', name })}
                {...grips}
                className={`${GRIP} touch-none ${back.x ? '-left-1.5' : '-right-1.5'} ${back.y ? '-top-1.5' : '-bottom-1.5'} ${back.x === back.y ? 'cursor-nwse-resize' : 'cursor-nesw-resize'}`}
                style={held?.kind === 'size' ? { transform: `translate(${held.by.x * zoom}px, ${held.by.y * zoom}px)` } : undefined}
              />
            )}
          </div>
        );
      })}
      {grown && chosen.length === 0 && (
        <span
          role="presentation"
          title={texts.resizeWhole}
          onPointerDown={(e) => pressGrip(e, { kind: 'whole' })}
          {...grips}
          className={`${GRIP} cursor-nwse-resize touch-none`}
          style={{ left: onScreen(grown).left + onScreen(grown).width - 6, top: onScreen(grown).top + onScreen(grown).height - 6 }}
        />
      )}
      {error !== undefined && (
        <p role="alert" className="absolute inset-x-3 bottom-3 m-0 rounded-lg bg-risk-soft px-3 py-2 text-xs text-risk">
          {sampleFailed(error)}
        </p>
      )}
    </div>
  );
}
