import { useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import { hasDefinition } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { StyleRule } from 'oak-format/engine/specs/look.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { PALETTE } from 'oak-format/engine/specs/color.js';
import { runUi } from '../../commands/run';
import { Section } from '../inspector/InspectorParts';
import { DefinitionLevels, LIST_TITLES, useOpenDefinition } from '../shell/DefinitionLevels';
import { DefinitionsPanel, type OpenFile } from '../shell/DefinitionsPanel';
import { AlphaBar } from '../ui/AlphaBar';
import { Button } from '../ui/Button';
import { ColorList, ColorWell } from './ColorList';
import { LevelPicker } from './LevelPicker';
import { isNameTaken, panelLevels, styleName, useDefinitions, type PanelLevel, type StyleLevel } from './look';
import { NameForm } from './NameForm';
import { useStylesPanel } from './store';
import { StyleEditor } from './StyleEditor';
import { StyleList } from './StyleList';
import { useReturnFocus } from './useReturnFocus';

const t = inspectorTexts();
const texts = t.styles;

const EMPTY_TITLES: Readonly<Record<StyleLevel, string>> = { file: texts.emptyShared, page: texts.emptyPage };

interface AddProps {
  levels: readonly PanelLevel[];
  paged: boolean;
}

/** The types that have something that goes around others, and those that have lines. */
const WITH_ZONES: ReadonlySet<string> = new Set(['flow', 'architecture', 'state', 'class', 'sequence', 'gantt', 'wireframe']);
const WITH_LINES: ReadonlySet<string> = new Set(['sequence', 'sankey']);
const basesOf = (kind: string): string[] => ['page', ...(WITH_ZONES.has(kind) ? ['zone'] : []), 'node', ...(isGraphKind(kind) || WITH_LINES.has(kind) ? ['edge'] : []), 'shape'];

/** A new style: one with a name, or the look of everything of a kind. */
function AddStyle({ levels, paged, kind }: AddProps & { kind: string }) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<StyleLevel>(paged ? 'page' : 'file');
  const button = useReturnFocus(open);
  const where = levels.find((l) => l.level === level) ?? levels[0];
  const add = (selector: string): void => {
    const { changed } = runUi('style_rule', { action: 'set_style', name: selector, look: {}, ...(paged ? { level } : {}) });
    if (!changed) return;
    setOpen(false);
    useStylesPanel.getState().edit({ name: selector, level });
  };
  const bases = basesOf(kind).filter((selector) => where && !hasDefinition(where.place.owner, 'styles', selector));
  if (!open) {
    return (
      <Button ref={button} variant="primary" className="w-full" onClick={() => setOpen(true)}>
        {texts.add}
      </Button>
    );
  }
  return (
    <NameForm
      label={texts.name}
      placeholder={texts.namePlaceholder}
      prefix="."
      isTaken={(name) => isNameTaken(levels, 'styles', `.${name}`)}
      onSave={(name) => add(`.${name}`)}
      onCancel={() => setOpen(false)}
      more={
        bases.length > 0 && (
          <div role="group" aria-labelledby="style-bases" className="flex flex-wrap gap-1.5 border-t border-line pt-2">
            <span id="style-bases" className="w-full text-[11px] leading-4 text-muted">
              {texts.addFor}
            </span>
            {bases.map((selector) => (
              <Button key={selector} className="flex-[1_1_auto]" onClick={() => add(selector)}>
                {styleName(selector)}
              </Button>
            ))}
          </div>
        )
      }
    >
      {paged && <LevelPicker value={level} onChange={setLevel} />}
    </NameForm>
  );
}

function AddColor({ levels, paged }: AddProps) {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<StyleLevel>(paged ? 'page' : 'file');
  const [value, setValue] = useState<string>(PALETTE.blue);
  const button = useReturnFocus(open);
  if (!open) {
    return (
      <Button ref={button} className="w-full" onClick={() => setOpen(true)}>
        {texts.addColor}
      </Button>
    );
  }
  return (
    <NameForm
      label={texts.colorName}
      placeholder={texts.colorPlaceholder}
      isTaken={(name) => isNameTaken(levels, 'colors', name)}
      onSave={(name) => {
        if (runUi('style_rule', { action: 'set_color', name, value, ...(paged ? { level } : {}) }).changed) setOpen(false);
      }}
      onCancel={() => setOpen(false)}
    >
      {paged && <LevelPicker value={level} onChange={setLevel} />}
      <div className="flex items-center gap-2 text-xs text-ink">
        <ColorWell label={t.common.color} value={value} onChange={setValue} />
        <span className="font-mono text-muted">{value}</span>
      </div>
      <AlphaBar label={t.common.color} hex={value} onChange={setValue} />
    </NameForm>
  );
}

const countOf = (file: JsonObject, page: string | undefined): string => texts.count(panelLevels(file, page).reduce((sum, { styles }) => sum + styles.length, 0));

const rulesOf = ({ styles }: PanelLevel): Readonly<Record<string, StyleRule>> => Object.fromEntries(styles.map(({ selector, rule }) => [selector, rule]));

function PanelBody({ file, view, page, locked }: OpenFile) {
  const editing = useStylesPanel((s) => s.editing);
  const { colors } = useDefinitions();
  const levels = panelLevels(file, page);
  const paged = isPagesDoc(file);
  const kind = view && view.kind !== 'file' && typeof view.doc.type === 'string' ? view.doc.type : '';
  const { edit } = useStylesPanel.getState();
  const { body, open } = useOpenDefinition({ editing, edit, levels, listOf: rulesOf });

  const own = levels.find(({ level }) => level === 'page');
  const seen = (level: PanelLevel) => (level.level === 'file' && paged ? level.colors : colors);
  return (
    <div ref={body} tabIndex={-1} className="outline-none">
      {open ? (
        <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
          <StyleEditor
            item={{ selector: open.name, rule: open.value }}
            level={open.level}
            paged={paged}
            colors={seen(open.level)}
            kind={kind}
            onRename={(name) => edit({ name, level: open.level.level })}
            onBack={() => edit(undefined)}
          />
        </fieldset>
      ) : (
        <>
          <div className="flex flex-col gap-3 px-3.5">
            <p className="m-0 text-xs leading-[1.55] text-muted">{texts.hint}</p>
            <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
              <AddStyle key={view?.kind === 'inline' ? view.page.id : ''} levels={levels} paged={own !== undefined} kind={kind} />
            </fieldset>
            <DefinitionLevels levels={levels} paged={paged} countIn={({ styles }) => styles.length} empty={EMPTY_TITLES}>
              {(level) => (
                <StyleList
                  file={file}
                  level={level}
                  title={paged ? LIST_TITLES[level.level] : texts.list}
                  paged={paged}
                  colors={seen(level)}
                  isReplaced={(selector) => level.level === 'file' && own !== undefined && hasDefinition(own.place.owner, 'styles', selector)}
                  locked={locked}
                />
              )}
            </DefinitionLevels>
            {levels.some(({ styles }) => styles.length > 1) && <p className="m-0 text-[11px] leading-4 text-muted">{texts.orderHint}</p>}
          </div>
          <Section title={texts.colors}>
            <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
              <p className="m-0 text-xs leading-[1.55] text-muted">{texts.colorsHint}</p>
              {levels
                .filter((level) => Object.keys(level.colors).length > 0)
                .map((level) => (
                  <div key={level.level} className="flex flex-col gap-1.5">
                    {paged && <span className="text-[11px] text-muted">{LIST_TITLES[level.level]}</span>}
                    <ColorList file={file} level={level} title={paged ? `${texts.colors}: ${LIST_TITLES[level.level].toLowerCase()}` : texts.colors} paged={paged} />
                  </div>
                ))}
              <AddColor levels={levels} paged={own !== undefined} />
            </fieldset>
          </Section>
        </>
      )}
    </div>
  );
}

/** The styles and the named colours of the open file. */
export function StylesPanel() {
  return (
    <DefinitionsPanel title={texts.title} count={countOf} imported={texts.imported}>
      {(open) => <PanelBody {...open} />}
    </DefinitionsPanel>
  );
}
