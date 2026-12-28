import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { hasDefinition } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { DefinitionLevels, LIST_TITLES, useOpenDefinition, type DefinitionKey } from '../shell/DefinitionLevels';
import { DefinitionsPanel, type OpenFile } from '../shell/DefinitionsPanel';
import { ReadyPanel } from '../ready/ReadyPanel';
import { useReady } from '../ready/store';
import { openFour, type FourStartProps } from '../styles/FourBody';
import { panelLevels, useDefinitions, type PanelLevel, type StyleLevel } from '../styles/look';
import { Segmented } from '../ui/Segmented';
import { AddMotion } from './AddMotion';
import { MotionEditor } from './MotionEditor';
import { MotionList } from './MotionList';
import { motionsOf } from './motions';
import { EffectEditor, effectsIn, EffectsStart } from './Effects';
import { OWN_KINDS, useEffectsPanel, useOwnKind, useTransitionsPanel, type OwnKind } from './four-store';
import { useMotionPanel } from './store';
import { TransitionEditor, transitionsIn, TransitionsStart } from './Transitions';

const t = motionPanelTexts();
const ready = readyPanelTexts();
const four = fourPanelTexts();

const EMPTY_TITLES: Readonly<Record<StyleLevel, string>> = { file: t.emptyShared, page: t.emptyPage };

const countIn = (level: PanelLevel): number => Object.keys(motionsOf(level)).length;
const COUNTS: Readonly<Record<OwnKind, (n: number) => string>> = { motions: t.count, transitions: four.transitions.count, effects: four.effects.count };

const KIND_OPTIONS = [
  { value: 'motions', label: t.title },
  { value: 'transitions', label: four.transitions.title },
  { value: 'effects', label: four.effects.title },
] as const satisfies readonly { value: OwnKind; label: string }[];

const PANELS = { motions: useMotionPanel, transitions: useTransitionsPanel, effects: useEffectsPanel } as const;
const LISTS: Readonly<Record<OwnKind, (level: PanelLevel) => Readonly<Record<string, object>>>> = {
  motions: motionsOf,
  transitions: ({ place }) => transitionsIn(place.owner),
  effects: ({ place }) => effectsIn(place.owner),
};

function MotionsStart({ open: { file, view, page, locked }, onRemoved }: FourStartProps) {
  const { colors } = useDefinitions();
  const levels = panelLevels(file, page);
  const paged = isPagesDoc(file);
  const own = levels.find(({ level }) => level === 'page');
  /** An animation of all the pages does not see the colours that one page has. */
  const seen = (level: PanelLevel): Definitions['colors'] => (level.level === 'file' && paged ? level.colors : colors);
  return (
    <>
      <p className="m-0 text-xs leading-[1.55] text-muted">{t.hint}</p>
      <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
        <AddMotion key={view?.kind === 'inline' ? view.page.id : ''} levels={levels} paged={own !== undefined} />
      </fieldset>
      <DefinitionLevels levels={levels} paged={paged} countIn={countIn} empty={EMPTY_TITLES}>
        {(level) => (
          <MotionList
            file={file}
            level={level}
            levels={levels}
            title={paged ? LIST_TITLES[level.level] : t.list}
            paged={paged}
            colors={seen(level)}
            isReplaced={(name) => level.level === 'file' && own !== undefined && hasDefinition(own.place.owner, 'motions', name)}
            locked={locked}
            onRemoved={onRemoved}
          />
        )}
      </DefinitionLevels>
    </>
  );
}
const STARTS = { motions: MotionsStart, transitions: TransitionsStart, effects: EffectsStart } as const;

interface EditorProps {
  kind: OwnKind;
  file: JsonObject;
  name: string;
  level: PanelLevel;
  edit: (key: DefinitionKey | undefined) => void;
}

function OwnEditor({ kind, file, name, level, edit }: EditorProps) {
  const motion = kind === 'motions' ? motionsOf(level)[name] : undefined;
  const transition = kind === 'transitions' ? transitionsIn(level.place.owner)[name] : undefined;
  const effect = kind === 'effects' ? effectsIn(level.place.owner)[name] : undefined;
  if (motion) return <MotionEditor {...{ name, motion, file, level }} paged={isPagesDoc(file)} onRename={(to) => edit({ name: to, level: level.level })} onBack={() => edit(undefined)} />;
  if (transition) return <TransitionEditor {...openFour(file, 'transitions', { name, level, value: transition }, edit)} />;
  return effect ? <EffectEditor {...openFour(file, 'effects', { name, level, value: effect }, edit)} /> : null;
}

function PanelBody(file: OpenFile) {
  const { kind, setKind } = useOwnKind();
  const editing = PANELS[kind]((s) => s.editing);
  const { edit } = PANELS[kind].getState();
  const levels = panelLevels(file.file, file.page);
  const total = levels.reduce((sum, level) => sum + OWN_KINDS.reduce((n, own) => n + Object.keys(LISTS[own](level)).length, 0), 0);
  const chosenView = useReady((s) => s.view);
  // A file without animations of its own opens in the ready ones.
  const shown = chosenView ?? (total > 0 ? 'own' : 'ready');
  const { body, open } = useOpenDefinition({ editing, edit, levels, listOf: LISTS[kind] });
  const Start = STARTS[kind];
  return (
    <div ref={body} tabIndex={-1} className="outline-none">
      {open ? (
        // The sample stays on top: what gets the keyboard is not left under it.
        <fieldset disabled={file.locked} className="m-0 min-w-0 border-0 p-0 [&_:is(button,input,select)]:scroll-mt-44">
          <OwnEditor kind={kind} file={file.file} name={open.name} level={open.level} edit={edit} />
        </fieldset>
      ) : (
        <div className="flex flex-col gap-3 px-3.5">
          <Segmented
            label={ready.views}
            value={shown}
            options={[
              { value: 'ready', label: ready.ready },
              { value: 'own', label: ready.own(total) },
            ]}
            onChange={(value) => useReady.getState().setView(value === 'own' ? 'own' : 'ready')}
          />
          {shown === 'ready' ? (
            <ReadyPanel {...file} />
          ) : (
            <>
              <Segmented label={four.motionKinds} value={kind} options={KIND_OPTIONS} onChange={(value) => setKind(OWN_KINDS.find((own) => own === value) ?? 'motions')} />
              <Start open={file} edit={edit} onRemoved={() => body.current?.focus()} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The own animations of the open file. */
export function MotionPanel() {
  const kind = useOwnKind((s) => s.kind);
  const countOf = (file: JsonObject, page: string | undefined): string => COUNTS[kind](panelLevels(file, page).reduce((sum, level) => sum + Object.keys(LISTS[kind](level)).length, 0));
  return (
    <DefinitionsPanel title={t.title} count={countOf} imported={t.imported}>
      {(open) => <PanelBody {...open} />}
    </DefinitionsPanel>
  );
}
