import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setAtPath } from '../../store/four-commands';
import { currentFileDoc, useDoc } from '../../store/doc';
import { openTemplate, templateLevel, useTemplatesPanel } from '../styles/four-store';
import { boxPath } from '../elements/box-parts';
import { useDefinitions } from '../styles/look';
import { offeredNames } from '../styles/seen';
import { DefinitionSelect } from './DefinitionSelect';

const texts = fourPanelTexts().inspector;

/** The template of a box, by its name; the box keeps what it says itself. */
export function TemplateField({ id, obj }: { id: string; obj: JsonObject }) {
  const { templates } = useDefinitions();
  const value = typeof obj.as === 'string' ? obj.as : undefined;
  const change = (name: string | undefined): void => {
    const path = boxPath(id);
    if (path !== undefined) setAtPath(path, { as: name ?? null });
  };
  const see = (): void => {
    if (value !== undefined && templateLevel(currentFileDoc(), useDoc.getState().page, value)) openTemplate(value);
    else useTemplatesPanel.getState().setOpen(true);
  };
  return (
    <DefinitionSelect
      id="f-template"
      label={texts.template}
      names={offeredNames(templates, value).map((name) => ({ value: name, label: name }))}
      value={value}
      blank={texts.templateNone}
      empty={texts.templateHint}
      missing={texts.templateMissing}
      see={texts.seeTemplates}
      onSee={see}
      onChange={change}
    />
  );
}
