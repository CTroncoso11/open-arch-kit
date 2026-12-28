import { useEffect, useRef, useState } from 'react';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import type { Json } from 'oak-format/engine/model/model.js';
import { FRAME_KEYS, frameKeys, type FrameKey } from 'oak-format/engine/model/look/animated.js';
import type { MotionFrame } from 'oak-format/engine/model/scene/data.js';
import type { HistoryMode } from '../../store/doc';
import { PropertyField, propertyLabel } from '../inspector/PropertyField';
import { Button } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { Glyph } from '../ui/Glyph';
import { setInFrame, usedKeys, valueAt, type Frames, type FrameValue } from './frames';

const t = motionPanelTexts();
const ID = 'motion';
const ROLES = ['node', 'shape', 'edge'] as const;

/** The properties by the kinds of piece that they change: "On boxes and free shapes". */
function byPieces(keys: readonly FrameKey[]): [string, FrameKey[]][] {
  const list = new Intl.ListFormat(uiLang(), { type: 'conjunction' });
  const groups = new Map<string, FrameKey[]>();
  for (const key of keys) {
    const pieces = list.format(ROLES.filter((role) => frameKeys(role).includes(key)).map((role) => t.pieces[role]));
    groups.set(pieces, [...(groups.get(pieces) ?? []), key]);
  }
  return [...groups];
}
const GROUPS = byPieces(FRAME_KEYS);

const isFrameValue = (value: Json): value is FrameValue => typeof value === 'number' || typeof value === 'string';

interface FrameEditorProps {
  frames: Frames;
  index: number;
  onChange: (frames: MotionFrame[], mode: HistoryMode) => void;
}

/** What one point of an animation changes: a control for each property, and those that it can still change. */
export function FrameEditor({ frames, index, onChange }: FrameEditorProps) {
  const [adding, setAdding] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  /** The property whose row was changed for another one: the keyboard goes on in it. */
  const follow = useRef<FrameKey>(undefined);
  const frame = frames[index];
  const used = usedKeys(frames);

  useEffect(() => {
    const key = follow.current;
    follow.current = undefined;
    if (key === undefined) return;
    const next = root.current?.querySelector<HTMLElement>(`[data-row="${key}"]`)?.querySelector<HTMLElement>('input, [data-set]') ?? root.current?.querySelector<HTMLElement>('[data-add]');
    next?.focus();
  }, [frames]);

  if (!frame) return null;
  const set = (key: FrameKey, value: FrameValue | undefined, mode: HistoryMode = 'push'): void => onChange(setInFrame(frames, index, key, value), mode);
  const start = (key: FrameKey): void => {
    follow.current = key;
    setAdding(false);
    set(key, valueAt(frames, key, frame.at));
  };
  const free = GROUPS.map(([pieces, keys]) => [pieces, keys.filter((key) => !used.includes(key))] as const).filter(([, keys]) => keys.length > 0);
  return (
    <div ref={root} className="flex flex-col gap-3">
      {used.length === 0 && <p className="m-0 text-xs leading-[1.55] text-muted">{t.noChanges}</p>}
      {used.map((key) => (
        <div key={key} data-row={key}>
          {frame[key] === undefined ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={CAPTION}>{propertyLabel(key)}</span>
                <span className="text-[11px] leading-4 text-muted">{t.between}</span>
              </span>
              <Button data-set aria-label={t.setHereFor(propertyLabel(key))} onClick={() => start(key)}>
                {t.setHere}
              </Button>
            </div>
          ) : (
            <PropertyField
              k={key}
              id={ID}
              value={frame[key]}
              onChange={(value, typing) => {
                if (value === undefined) follow.current = key;
                if (value === undefined || isFrameValue(value)) set(key, value, typing ? 'coalesce' : 'push');
              }}
            />
          )}
        </div>
      ))}
      {free.length > 0 ? (
        <div className="flex flex-col gap-2">
          <Button data-add aria-expanded={adding} active={adding} onClick={() => setAdding((open) => !open)}>
            <Glyph name="add" className="size-4" />
            {t.addChange}
          </Button>
          {adding && (
            <div className="flex flex-col gap-2 rounded border border-line bg-soft p-2.5">
              {free.map(([pieces, keys]) => (
                <div key={pieces} role="group" aria-label={t.onlyIn(pieces)} className="flex flex-wrap gap-1.5">
                  <span aria-hidden className="w-full text-[11px] leading-4 text-muted">
                    {t.onlyIn(pieces)}
                  </span>
                  {keys.map((key) => (
                    <Button key={key} aria-label={t.addChangeFor(propertyLabel(key))} onClick={() => start(key)}>
                      {propertyLabel(key)}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="m-0 text-[11px] leading-4 text-muted">{t.allUsed}</p>
      )}
    </div>
  );
}
