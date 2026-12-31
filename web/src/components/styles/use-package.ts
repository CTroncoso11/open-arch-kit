import { useCallback, useEffect, useState } from 'react';
import { readPack, type ReadPack } from 'oak-format/engine/model/four/pack.js';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { CloudError } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { packages } from '../../api/packages';
import { currentFileDoc, watchPlace } from '../../store/doc';
import { editPackage } from '../../store/four-commands';
import { useUi } from '../../store/ui';
import { packagesIn } from './package-parts';

const texts = fourPanelTexts().packages;

/** The name of a package in the community; one that nobody published can have the same form. */
export const publishedName = (name: string): [owner: string, short: string] => {
  const at = name.indexOf('/');
  return [name.slice(0, at), name.slice(at + 1)];
};

/** Puts the copy of a `.oakpack` in the open file, over the one that it has. True when the file changed. */
export function putPackage(text: string): boolean {
  const read = readPack(text);
  if ('errors' in read) {
    useUi.getState().notify(texts.badPack(read.errors.join('; ')), 'bad');
    return false;
  }
  const { name } = read.pack;
  const isThere = Object.hasOwn(packagesIn(currentFileDoc() ?? {}), name);
  const { changed } = editPackage({ action: isThere ? 'update' : 'add', pack: text });
  if (changed) useUi.getState().notify(isThere ? texts.updated(name) : texts.added(name), 'good');
  return changed;
}

/** Brings a package of the community to the open file and counts the use. */
export async function bringPublished(owner: string, short: string): Promise<void> {
  const isStillHere = watchPlace();
  try {
    const { text } = await packages.latest(owner, short);
    if (isStillHere() && putPackage(text)) await packages.use(owner, short).catch(() => undefined);
  } catch (err) {
    useUi.getState().notify(texts.notBrought(errorText(err)), 'bad');
  }
}

export interface Latest {
  text: string;
  pack: ReadPack;
}

interface Found {
  /** By name, without those that nobody published. */
  latest: Readonly<Record<string, Latest>>;
  /** Why some of them could not be asked. */
  error?: string | undefined;
}

async function askLatest(name: string): Promise<{ latest?: Latest; error?: string }> {
  try {
    const { text } = await packages.latest(...publishedName(name));
    const read = readPack(text);
    return 'errors' in read ? { error: read.errors.join('; ') } : { latest: { text, pack: read.pack } };
  } catch (err) {
    return err instanceof CloudError && err.status === 404 ? {} : { error: errorText(err) };
  }
}

/** The last versions that the community has of some packages. */
export function useLatest(names: readonly string[], isOnline: boolean): Found & { retry: () => void } {
  const [found, setFound] = useState<Found>({ latest: {} });
  const [turn, setTurn] = useState(0);
  const asked = isOnline ? names.join(' ') : '';
  useEffect(() => {
    if (asked === '') return setFound({ latest: {} });
    let isHere = true;
    const list = asked.split(' ');
    void Promise.all(list.map(askLatest)).then((answers) => {
      if (!isHere) return;
      const latest = Object.fromEntries(answers.flatMap((answer, i) => (answer.latest && list[i] !== undefined ? [[list[i], answer.latest]] : [])));
      setFound({ latest, error: answers.find((answer) => answer.error !== undefined)?.error });
    });
    return () => {
      isHere = false;
    };
  }, [asked, turn]);
  return { ...found, retry: useCallback(() => setTurn((n) => n + 1), []) };
}
