import { DATA_BASE } from 'virtual:panel-data';
import { isIconName } from 'oak-format/engine/icons.js';
import { platform, setDataBase } from '../../drawing/platform';

/** Brings the file with an icon of a library, a brand or a cloud, which are not in the page; undefined when there is nothing to bring. */
export function bringIcon(name: string): Promise<void> | undefined {
  if (isIconName(name) || !platform.icons.pending().includes(name)) return undefined;
  setDataBase(DATA_BASE);
  return platform.icons.loadPending();
}

/** Whether a drawing has the icon. Without connection nobody knows, and it counts as one. */
export async function hasIcon(name: string): Promise<boolean> {
  try {
    await bringIcon(name);
    return isIconName(name);
  } catch {
    return true;
  }
}
