import { z } from 'zod';
import { drawing } from '../drawing/index';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { getJson, jsonBody, panelText, parseJson } from './client';
import { EditableFormatSchema, FileKindSchema } from './schemas';

export const TemplateSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  type: FileKindSchema,
  format: EditableFormatSchema,
  content: z.string(),
});
export type Template = z.infer<typeof TemplateSchema>;

const CreatedSchema = z.object({ path: z.string() });

/** The templates of the page language; entries that do not match the schema are skipped. */
export async function listTemplates(): Promise<Template[]> {
  const body: unknown = parseJson(await panelText(`templates/${uiLang()}.json`));
  if (!Array.isArray(body)) return [];
  return body.flatMap((entry) => {
    const parsed = TemplateSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Creates `<name>` from a template; returns the new file's path. Fails with status 409 when it already exists. */
export async function createFromTemplate(name: string, template: string): Promise<string> {
  const created = await getJson('/api/new', CreatedSchema, jsonBody('POST', { name, template }));
  return created.path;
}

const WEB_FONT_LINK = /<link\b[^>]*\bhref="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>/g;

/** A page without its web-font links: a small thumbnail does not need them, and each one would fetch the fonts again. */
export const withoutWebFonts = (html: string): string => html.replace(WEB_FONT_LINK, '');

/** Renders a template the same way the canvas does (an A4 HTML page), for a thumbnail. */
export const templatePreview = (template: Template, signal?: AbortSignal): Promise<string> =>
  drawing.preview(`${template.id}.${template.format}`, template.content, undefined, signal, 'thumbnail').then((out) => withoutWebFonts(out.html));
