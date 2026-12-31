import { create } from 'zustand';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { withPackage, type ReadPack } from 'oak-format/engine/model/four/pack.js';
import { DEFINITION_LIMITS } from 'oak-format/engine/model/look/limits.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { errorText } from '../../api/errors';
import { packages } from '../../api/packages';
import { codecFor } from '../../spec/codec';
import { currentFileDoc, flushCollab, setComparing, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { communityTexts } from '../../../../src/i18n/community.ts';

interface PendingUse {
  pack: ReadPack;
  owner: string;
  name: string;
  title: string;
  linkKey: string | undefined;
}

const pending = new Map<string, PendingUse>();

interface Try {
  docId: string;
  file: string;
  /** The last real text of the diagram: what going back shows. */
  text: string;
  /** The text on screen, with the package in it. */
  tried: string;
  pack: ReadPack;
  label: string;
}

/** The package being tried on an open diagram without saving it. */
export const useTry = create<{ active?: Try }>()(() => ({}));

/** The file with the package in it, within the limits of packages of one file. */
function withinLimits(file: JsonObject, pack: ReadPack): JsonObject {
  const next = withPackage(file, pack);
  const copies = isObject(next.packages) ? Object.values(next.packages) : [];
  const over = DEFINITION_LIMITS.find(({ kind, max, sizeOf }) => kind === 'packages' && copies.reduce<number>((sum, copy) => sum + sizeOf(copy), 0) > max);
  if (over) throw new Error(over.message());
  return next;
}

/** Copies the package into the open diagram and saves that change. Throws when it cannot be added. */
export function applyPackageToOpen(pack: ReadPack, owner: string, name: string, title: string, linkKey?: string): void {
  const t = communityTexts().package;
  restorePackageTry();
  const doc = currentFileDoc();
  if (!doc) throw new Error(t.useInEmpty);
  if (!useDoc.getState().replace(withinLimits(doc, pack))) throw new Error(t.useRefused);
  void packages.use(owner, name, linkKey).catch(() => undefined);
  useUi.getState().notify(t.used(title));
}

/** Remembers a package to add to `docId` as soon as it finishes opening. */
export function queuePackageUse(docId: string, pack: ReadPack, owner: string, name: string, title: string, linkKey?: string): void {
  pending.set(docId, { pack, owner, name, title, linkKey });
}

/** Adds the pending package once the open document has its content; false when it is not ready yet. */
export function applyPendingPackageUse(docId: string): boolean {
  const item = pending.get(docId);
  if (!item || !currentFileDoc()) return false;
  pending.delete(docId);
  try {
    applyPackageToOpen(item.pack, item.owner, item.name, item.title, item.linkKey);
  } catch (err) {
    useUi.getState().notify(communityTexts().package.useFailed(errorText(err)), 'bad');
  }
  return true;
}

/** Forgets queued packages (tests start clean). */
export function resetPendingPackageUses(): void {
  pending.clear();
}

function triedText(file: string, text: string, pack: ReadPack): string | undefined {
  const codec = codecFor(file);
  const doc = codec.parse(text);
  return doc && codec.serialize(withinLimits(doc, pack), text);
}

/** Shows the package on the open diagram without saving: the diagram is read-only until the try ends. Throws when it cannot be shown. */
export function startPackageTry(docId: string, pack: ReadPack, label: string): void {
  restorePackageTry();
  flushCollab();
  const { file, text, comparing } = useDoc.getState();
  const refused = communityTexts().package.tryDisabled;
  if (comparing || !file?.startsWith(`${docId}.`)) throw new Error(refused);
  const tried = triedText(file, text, pack);
  if (tried === undefined) throw new Error(refused);
  setComparing(true);
  useTry.setState({ active: { docId, file, text, tried, pack, label } });
  useDoc.setState({ text: tried });
}

/** Puts the diagram back as it is without the try. False when there was none. */
export function restorePackageTry(): boolean {
  const active = useTry.getState().active;
  if (!active) return false;
  useTry.setState({ active: undefined });
  if (useDoc.getState().file === active.file) useDoc.setState({ text: active.text });
  setComparing(false);
  return true;
}

useDoc.subscribe((s) => {
  const active = useTry.getState().active;
  if (!active) return;
  if (s.file !== active.file) {
    useTry.setState({ active: undefined });
    setComparing(false);
  } else if (!s.comparing) {
    restorePackageTry();
  } else if (s.text !== active.tried) {
    // Somebody else changed the diagram: that is the real one now, and the try goes on top of it.
    let tried: string | undefined;
    try {
      tried = triedText(active.file, s.text, active.pack);
    } catch {
      tried = undefined;
    }
    useTry.setState({ active: { ...active, text: s.text, tried: tried ?? s.text } });
    if (tried !== undefined) useDoc.setState({ text: tried });
  }
});

/** The store turns changes away with the words of comparing: while trying, they are these. */
useUi.subscribe((s) => {
  const active = useTry.getState().active;
  if (active && s.toast === panelTexts().doc.comparing) s.notify(communityTexts().package.trying(active.label));
});
