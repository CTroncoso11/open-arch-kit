import { ApiError, api } from '../../api/client';
import type { EditableFormat } from '../../api/schemas';
import { drawing } from '../../drawing/index';
import { EXTENSION, stripExtension } from '../../spec/codec';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { FORMAT_NAME } from './kinds';
import { switchFile } from './navigation';
import { shellTexts } from '../../../../src/i18n/shell.ts';

export function showLosses(title: string, losses: readonly string[]): void {
  useUi.getState().showNotice(losses.length > 0 ? { title, items: [...losses] } : undefined);
}

const MAX_NAME_TRIES = 100;
const CONFLICT = 409;

/** Creates `base.ext`, else `base-2.ext`, `base-3.ext`, … (the server refuses to overwrite) and returns the path written. */
export async function createFree(base: string, ext: string, text: string): Promise<string> {
  for (let i = 1; i <= MAX_NAME_TRIES; i++) {
    const path = i === 1 ? `${base}${ext}` : `${base}-${i}${ext}`;
    try {
      await api.createFile(path, text);
      return path;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== CONFLICT) throw err;
    }
  }
  throw new ApiError(CONFLICT, shellTexts().convert.noFreeName(`${base}${ext}`));
}

/**
 * Converts `text` (any supported format; `source` names it by extension, undefined lets the converter detect it) into a NEW editable file next to `target`
 * (same folder and base name, never overwriting), opens it and lists what the conversion could not keep.
 */
export async function convertToNewFile(text: string, source: string | undefined, target: string, to: EditableFormat): Promise<string> {
  const out = await drawing.convert(text, to, source);
  const path = await createFree(stripExtension(target), EXTENSION[to], out.text);
  await useWorkspace.getState().refresh();
  await switchFile(path);
  useUi.getState().notify(shellTexts().common.created(path));
  showLosses(shellTexts().convert.losses(FORMAT_NAME[to]), out.losses);
  return path;
}
