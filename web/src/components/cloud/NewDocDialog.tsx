import { api } from '../../api/client';
import type { NewDoc } from '../../api/cloud';
import { DiagramTypeSchema, type DiagramType } from '../../api/schemas';
import type { Template } from '../../api/templates';
import { withTitle } from '../../../../src/new-names.ts';
import { codecFor, EXTENSION, loadCodecs } from '../../spec/codec';
import { effectiveFormat } from '../shell/FormatToggle';
import type { NewDiagram } from '../shell/new-diagram';
import { NewDiagramDialog } from '../shell/NewDiagramDialog';
import { createDoc, freeTitle } from './state';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const isDiagramType = (kind: string): kind is DiagramType => DiagramTypeSchema.safeParse(kind).success;

async function templateDoc(title: string, template: Template): Promise<NewDoc> {
  if (template.format === 'oak') await loadCodecs();
  const content = codecFor(`plantilla${EXTENSION[template.format]}`).parse(template.content);
  if (!content) throw new Error(collabTexts().newDoc.badTemplate(template.title));
  return { title, format: template.format, content: withTitle(content, title) };
}

/** A starter or a template becomes a new document, under the first free name, and opens. */
export async function createDocFrom(diagram: NewDiagram): Promise<void> {
  const title = await freeTitle(diagram.name);
  if ('template' in diagram) return createDoc(await templateDoc(title, diagram.template));
  const { type, format } = diagram;
  if (!isDiagramType(type)) throw new Error(collabTexts().newDoc.badType);
  return createDoc({ title, format: effectiveFormat(format), content: withTitle(await api.starter(type), title) });
}

/** «Nuevo diagrama» on the collaboration server. */
export const NewDocDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => (
  <NewDiagramDialog open={open} onClose={onClose} create={createDocFrom} only={isDiagramType} first="flow" />
);
