import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { readyTexts } from '../../../../src/i18n/ready.ts';
import { TAP_HINTS } from 'oak-format/engine/model/data/types.js';
import { ACTIONS_MAX } from 'oak-format/engine/model/limits.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { editTap } from '../canvas/player/edited-case';
import { animateOf } from '../canvas/player/step-elements';
import { ActionIcon } from '../canvas/player/ActionIcon';
import { sayAction, usePieces } from '../canvas/player/usePieces';
import { runUi, runUiAll } from '../../commands/run';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Segmented } from '../ui/Segmented';
import { Select, type SelectOption } from '../ui/Select';
import { Glyph } from '../ui/Glyph';
import { Section } from './InspectorParts';
import { answerActions, answerKey, currentAnswer, neighbours, readyPlays, type TapAnswer } from './tap-answers';
import { Row } from './ToggleGroup';

const texts = inspectorTexts().tap;

const HINTS = TAP_HINTS.map((hint) => ({ value: hint, label: texts.hints[hint] }));

/** The actions of a tap as the file has them, read the same way as those of a step. */
const actionsOf = (tap: JsonObject): readonly Action[] => animateOf({ steps: [{ actions: tap.actions ?? [] }] }).steps?.[0]?.actions ?? [];

/** What happens when a person touches this piece in a player. */
export function TapSection({ id }: { id: string }) {
  const pieces = usePieces();
  const { doc, definitions, names, index } = pieces;
  if (!index.piece(id)) return null;
  const tap = objects(doc.taps).find((item) => item.on === id);
  const actions = tap ? actionsOf(tap) : [];
  const motionName = (motion: string): string => Object.entries(readyTexts().motions).find(([key]) => key === motion)?.[1].name ?? motion;

  const answers: readonly TapAnswer[] = [...neighbours(doc, id).map((to): TapAnswer => ({ kind: 'send', to })), { kind: 'falls' }, ...readyPlays.map((motion): TapAnswer => ({ kind: 'play', motion }))];
  const label = (answer: TapAnswer): string => (answer.kind === 'send' ? texts.send(names.piece(answer.to)) : answer.kind === 'play' ? texts.play(motionName(answer.motion)) : texts.falls);
  const value = tap ? currentAnswer(actions, id) : '';
  const options: SelectOption[] = [...answers.map((answer) => ({ value: answerKey(answer), label: label(answer) })), ...(value === 'custom' ? [{ value, label: texts.custom, disabled: true }] : [])];

  const choose = (key: string): void => {
    if (key === '') return void runUi('tap_edit', { action: 'delete', on: id }, { keepSelection: true });
    const answer = answers.find((known) => answerKey(known) === key);
    if (!answer) return;
    const { actions: next, defines } = answerActions(answer, id, doc, definitions);
    runUiAll([...defines, { name: 'tap_edit', args: { action: tap ? 'set' : 'add', on: id, actions: next } }], { keepSelection: true });
  };
  const setHint = (hint: string): void => void runUi('tap_edit', { action: 'set', on: id, hint: TAP_HINTS.find((known) => known === hint && known !== 'ring') ?? null }, { keepSelection: true });
  const editActions = (args: Readonly<Record<string, Json>>): void => void runUi('animation_edit', { tap: id, step: 0, ...args }, { keepSelection: true });

  return (
    <Section id="tap" title={texts.title} empty={!tap}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        <Row title={texts.what}>
          <Select label={texts.what} value={value} blank={texts.nothing} options={options} onChange={choose} />
        </Row>
        {tap && (
          <>
            <Row title={texts.hint}>
              <Segmented label={texts.hint} options={HINTS} value={typeof tap.hint === 'string' ? tap.hint : 'ring'} implied={tap.hint === undefined} onChange={setHint} />
            </Row>
            <Row title={texts.actions}>
              <ol aria-label={texts.actions} className="m-0 flex list-none flex-col gap-1 p-0">
                {actions.slice(0, ACTIONS_MAX).map((action, at) => (
                  <li key={`${at}-${action.do}`} className="flex min-w-0 items-center gap-1.5 text-xs text-navy">
                    <ActionIcon kind={action.do} />
                    <span className="min-w-0 flex-1 truncate" title={sayAction(action, pieces)}>
                      {sayAction(action, pieces)}
                    </span>
                    {actions.length > 1 && (
                      <>
                        <IconButton label={texts.up(at + 1)} disabled={at === 0} onClick={() => editActions({ action: 'move_action', path: [at], to: [at - 1] })}>
                          <Glyph name="up" className="size-4" />
                        </IconButton>
                        <IconButton label={texts.down(at + 1)} disabled={at === actions.length - 1} onClick={() => editActions({ action: 'move_action', path: [at], to: [at + 1] })}>
                          <Glyph name="down" className="size-4" />
                        </IconButton>
                        <IconButton label={texts.removeOne(at + 1)} variant="danger" onClick={() => editActions({ action: 'remove_action', path: [at] })}>
                          <Glyph name="remove" className="size-4" />
                        </IconButton>
                      </>
                    )}
                  </li>
                ))}
              </ol>
              <Button className="mt-1.5 w-full" onClick={() => editTap(id)}>
                {texts.edit}
              </Button>
            </Row>
          </>
        )}
      </div>
    </Section>
  );
}
