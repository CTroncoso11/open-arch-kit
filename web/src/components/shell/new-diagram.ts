import { errorText } from '../../api/errors';
import type { EditableFormat, StarterType } from '../../api/schemas';
import type { Template } from '../../api/templates';
import { useUi } from '../../store/ui';
import { useAction } from '../cloud/useAction';
import { shellTexts } from '../../../../src/i18n/shell.ts';

/** What a new diagram starts from, with the name it asks for (a repeated one gets a number). */
export type NewDiagram<T extends StarterType = StarterType> = { name: string } & ({ type: T; format: EditableFormat } | { template: Template });

export type CreateDiagram<T extends StarterType = StarterType> = (diagram: NewDiagram<T>) => Promise<void>;

/** The name of a diagram nobody named, in the language of the panel. */
export const UNNAMED = shellTexts().common.newDiagram;

/** «Usar plantilla»: creates the diagram with the template's name and opens it, with nothing to fill in. */
export function useTemplateStart(create: CreateDiagram): { busy: boolean; start: (template: Template) => void } {
  const { busy, run } = useAction();
  const start = (template: Template): void =>
    void run(async () => {
      try {
        await create({ name: template.title, template });
      } catch (err) {
        useUi.getState().notify(shellTexts().newDiagram.failed(errorText(err)), 'bad');
      }
    });
  return { busy, start };
}
