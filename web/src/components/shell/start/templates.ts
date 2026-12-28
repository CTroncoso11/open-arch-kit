import { useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { createFromTemplate, listTemplates, templatePreview, type Template } from '../../../api/templates';
import { DrawingError } from '../../../drawing/client';
import { usePreview } from '../../../store/preview';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { effectiveFormat } from '../FormatToggle';
import { switchFile } from '../navigation';
import type { NewDiagram } from '../new-diagram';
import { errorText } from '../../../api/errors';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

let listing: Promise<Template[]> | undefined;
const previews = new Map<string, Promise<string>>();

/** Forgets cached templates and previews (tests, or after the server changed them). */
export function resetTemplateCache(): void {
  listing = undefined;
  previews.clear();
}

export type TemplatesState = { status: 'loading' } | { status: 'ready'; templates: Template[] } | { status: 'error'; message: string };

/** The server's templates, fetched once per page load. */
export function useTemplates(): TemplatesState {
  const [state, setState] = useState<TemplatesState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    listing ??= listTemplates();
    listing.then(
      (templates) => {
        if (alive) setState({ status: 'ready', templates });
      },
      (err: unknown) => {
        listing = undefined;
        if (alive) setState({ status: 'error', message: errorText(err) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/** Lets the canvas notice explain that the drawing worker must be reloaded or is not supported. */
function reportWorkerError(err: unknown): void {
  if (err instanceof DrawingError && (err.reason === 'missing' || err.reason === 'unsupported')) {
    usePreview.setState({ error: err.message, errorReason: err.reason, diagnostics: [] });
  }
}

/** The rendered HTML of a template; undefined while loading, null when it cannot be rendered. */
export function useTemplatePreview(template: Template): string | null | undefined {
  const [html, setHtml] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let job = previews.get(template.id);
    if (!job) {
      job = templatePreview(template);
      previews.set(template.id, job);
    }
    const current = job;
    current.then(
      (out) => {
        if (alive) setHtml(out);
      },
      (err: unknown) => {
        if (previews.get(template.id) === current) previews.delete(template.id);
        if (!alive) return;
        reportWorkerError(err);
        setHtml(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [template]);
  return html;
}

/** Runs `create` (which returns the new path), then lists the folder again and opens the file. */
export async function createAndOpen(create: () => Promise<string>): Promise<void> {
  const path = await create();
  await useWorkspace.getState().refresh();
  await switchFile(path);
  useUi.getState().notify(shellTexts().common.created(path));
}

/** A starter or a template becomes a new file of the folder (the server numbers a repeated name) and opens. */
export const createFile = (diagram: NewDiagram): Promise<void> =>
  createAndOpen(() =>
    'template' in diagram ? createFromTemplate(diagram.name, diagram.template.id) : api.create(diagram.name, diagram.type, effectiveFormat(diagram.format)),
  );
