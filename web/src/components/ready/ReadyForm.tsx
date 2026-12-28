import { useId, type ReactNode } from 'react';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import type { ReadyDrawing, ReadyRoles } from '../../../../src/model/scene/ready/index.ts';
import { Button } from '../ui/Button';
import { CAPTION, Field } from '../ui/Field';
import { IconButton } from '../ui/IconButton';
import { NumberSlider } from '../ui/NumberSlider';
import { Segmented } from '../ui/Segmented';
import { Select, type SelectOption } from '../ui/Select';
import { Glyph } from '../ui/Glyph';
import { READY_ORDERS, READY_PLACES, linesText, roleName, withRole, type ReadyItem, type ReadyPlace, type ReadyPlan } from './pieces';
import { useReady } from './store';

const t = readyPanelTexts();

const Hand = () => (
  <svg viewBox="0 0 20 24" aria-hidden className="h-4 w-3.5 fill-none stroke-current stroke-[1.8]">
    <path d="M7 12V4a2 2 0 0 1 4 0v7l5 1.200c1.300.300 2 1.400 1.800 2.700l-.8 4.600A3 3 0 0 1 14 22h-3.500a3 3 0 0 1-2.400-1.200L3 14.500a1.600 1.600 0 0 1 2.400-2.100z" strokeLinejoin="round" />
  </svg>
);

const Hint = ({ children }: { children: ReactNode }) => <p className="m-0 text-[11px] leading-4 text-muted">{children}</p>;

const boxOptions = ({ pieces }: ReadyDrawing): SelectOption[] => pieces.map(({ id, title }) => ({ value: id, label: title }));

interface RolesProps {
  item: ReadyItem;
  drawing: ReadyDrawing;
  roles: ReadyRoles;
  /** The person goes to the drawing to answer. */
  onAsk: (role: string) => void;
}

/** Which box does each thing: guessed, from a list, or by touching the drawing. */
function Roles({ item, drawing, roles, onAsk }: RolesProps) {
  const base = useId();
  const asking = useReady((s) => s.asking);
  const { change, ask } = useReady.getState();
  const options = boxOptions(drawing);
  return (
    <div className="flex flex-col gap-1.5">
      {item.roles.map(({ id, optional }) => {
        const name = roleName(id);
        const isAsking = asking === id;
        return (
          <div key={id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-1.5">
            <label htmlFor={`${base}-${id}`} className="text-xs leading-4 text-navy">
              {name}
            </label>
            <Select
              id={`${base}-${id}`}
              value={roles[id] ?? ''}
              options={options}
              {...(optional || roles[id] === undefined ? { blank: t.anywhere } : {})}
              onChange={(piece) => {
                const { [id]: _, ...rest } = roles;
                change({ roles: piece === '' ? rest : withRole(roles, id, piece), asking: undefined });
              }}
            />
            <IconButton label={t.touch(name)} active={isAsking} aria-pressed={isAsking} onClick={() => (isAsking ? ask(undefined) : onAsk(id))}>
              <Hand />
            </IconButton>
          </div>
        );
      })}
      <p role="status" className="m-0 text-[11px] leading-4 font-semibold text-brand-dark empty:hidden">
        {asking !== undefined && t.touchNow(roleName(asking))}
      </p>
    </div>
  );
}

/** What an animation moves: the pieces as chips, and a list to add one with the keyboard. */
function Targets({ drawing, targets }: { drawing: ReadyDrawing; targets: readonly string[] }) {
  const id = useId();
  const { change } = useReady.getState();
  const nameOf = (target: string): string => {
    const [from = '', to] = target.split('->');
    return to === undefined || drawing.pieces.some((piece) => piece.id === target) ? (drawing.pieces.find((piece) => piece.id === target)?.title ?? target) : linesText([{ from, to }], drawing);
  };
  return (
    <Field label={t.pieces} htmlFor={id}>
      {targets.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
          {targets.map((target) => (
            <li key={target} className="flex max-w-full items-center rounded border border-line bg-soft pl-2 text-xs text-navy">
              <span className="truncate">{nameOf(target)}</span>
              <Button variant="ghost" aria-label={t.takeOut(nameOf(target))} title={t.takeOut(nameOf(target))} className="h-6! px-1.5!" onClick={() => change({ targets: targets.filter((other) => other !== target) })}>
                <Glyph name="close" className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Select id={id} value="" blank={t.addPiece} options={boxOptions(drawing).filter(({ value }) => !targets.includes(value))} onChange={(piece) => piece !== '' && change({ targets: [...targets, piece] })} />
      <Hint>{t.touchPiece}</Hint>
    </Field>
  );
}

interface ReadyFormProps extends RolesProps {
  targets: readonly string[];
  plan: ReadyPlan;
  /** The step that is on the canvas. */
  step: number | undefined;
  /** How many steps the diagram has already. */
  before: number;
  place: ReadyPlace;
}

/** What a chosen piece asks for, what it writes and where it goes. */
export function ReadyForm({ item, drawing, roles, targets, plan, step, before, place, onAsk }: ReadyFormProps) {
  const base = useId();
  const knob = useReady((s) => s.knob);
  const order = useReady((s) => s.order);
  const { change, setPlace } = useReady.getState();
  const places = READY_PLACES.filter((id) => id !== 'replace' || before > 0);
  return (
    <div className="flex flex-col gap-3">
      {item.kind === 'motion' && <Targets drawing={drawing} targets={targets} />}
      {item.roles.length > 0 && <Roles item={item} drawing={drawing} roles={roles} onAsk={onAsk} />}
      {item.kind === 'chain' && (
        <Field label={t.order} htmlFor={`${base}-order`}>
          <Select id={`${base}-order`} value={order} options={READY_ORDERS} onChange={(value) => change({ order: READY_ORDERS.find((o) => o.value === value)?.value ?? order })} />
        </Field>
      )}
      {item.knob && (
        <Field label={item.knob.label} htmlFor={`${base}-knob`}>
          <NumberSlider
            id={`${base}-knob`}
            label={item.knob.label}
            value={knob ?? item.knob.start}
            min={item.knob.min}
            max={item.knob.max}
            step={item.knob.step}
            {...(item.knob.unit === undefined ? {} : { unit: item.knob.unit })}
            onChange={(value) => change({ knob: value })}
          />
        </Field>
      )}
      {plan.steps.length > 0 && item.kind !== 'motion' && item.kind !== 'chain' && (
        <div className="flex flex-col gap-1">
          <span className={CAPTION}>{t.steps}</span>
          <ol aria-label={t.steps} className="m-0 flex list-none flex-col gap-px p-0 text-xs leading-4 text-navy">
            {plan.steps.map((label, i) => (
              <li key={i} aria-current={step === i ? 'step' : undefined} className={`flex gap-1.5 rounded-sm border-l-2 px-1.5 py-1 ${step === i ? 'border-brand bg-soft' : 'border-transparent'}`}>
                <span className="flex-none font-bold text-muted tabular-nums">{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className={CAPTION}>{t.where}</span>
        <Segmented label={t.where} value={place} options={places.map((value) => ({ value, label: t.place[value] }))} onChange={(value) => setPlace(READY_PLACES.find((id) => id === value) ?? 'append')} />
        <Hint>{place === 'scenario' ? t.placeHint.scenario : t.placeHint[place](before)}</Hint>
      </div>
    </div>
  );
}
