import { useRef, useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import { OWN_PREFIX } from 'oak-format/engine/model/icons/own.js';
import { ICON_LIB_LABEL } from '../../../../src/model/index.ts';
import { api } from '../../api/client';
import type { Vocab } from '../../api/schemas';
import { useIcons } from '../../store/icons';
import { Combobox, rankItems, type ComboItem, type Suggest } from '../ui/Combobox';
import { OwnIconThumb } from './OwnIconThumb';
import { ownIconOf, useOwnIcons, type OwnIcons } from './packet-data';
import { addIconFiles } from './svg-files';
import { SvgButton } from './SvgButton';

const texts = packetsPanelTexts();
const SHOWN = 12;
/** How many of the own icons go before the others when nothing asks for them. */
const OWN_FIRST = 5;
const BRANDS: ComboItem = { value: 'si:', hint: inspectorTexts().control.brandHint };

const ownItems = (icons: OwnIcons): ComboItem[] =>
  Object.entries(icons).map(([name, svg]) => ({ value: `${OWN_PREFIX}${name}`, hint: texts.ownIcon, icon: <OwnIconThumb svg={svg} className="size-5 self-center" /> }));

/** The icons of the file, those of Oak, the logos of brands and those of the libraries. */
function iconSuggest(icons: OwnIcons, vocab: Vocab | undefined, requestCatalog: () => Promise<void>): Suggest {
  const own = ownItems(icons);
  const local = [...(vocab?.icons ?? []).map((value) => ({ value })), BRANDS];
  return async (q) => {
    if (q.startsWith(OWN_PREFIX)) return rankItems(own, q, SHOWN);
    await requestCatalog();
    if (q.startsWith(BRANDS.value) && q.length >= 4) {
      return api
        .icons(q.slice(BRANDS.value.length))
        .then((list) => list.slice(0, SHOWN).map((b) => ({ value: b.slug, hint: b.title })))
        .catch(() => []);
    }
    const state = useIcons.getState();
    const library = q.trim()
      ? state
          .catalog()
          .search(q, SHOWN)
          .map((hit) => ({
            value: hit.name,
            hint: ` — ${hit.title} · ${state.manifest?.libs.find((meta) => meta.id === hit.lib)?.label ?? ICON_LIB_LABEL[hit.lib]}`,
          }))
      : [];
    return [...rankItems(own, q, OWN_FIRST), ...rankItems(local, q), ...library].slice(0, SHOWN);
  };
}

interface IconFieldProps {
  id: string;
  value: string;
  vocab: Vocab | undefined;
  onCommit: (value: string) => void;
}

/** The icon of a box, a shape or a packet: one of the lists, one of the file, or an .svg that goes into the file now. */
export function IconField({ id, value, vocab, onCommit }: IconFieldProps) {
  const { icons, level } = useOwnIcons();
  const [problem, setProblem] = useState<string>();
  const catalogRequest = useRef<Promise<void> | undefined>(undefined);
  const requestCatalog = (): Promise<void> => (catalogRequest.current ??= useIcons.getState().loadAllIndexes());
  const svg = ownIconOf(icons, value);
  const commit = (next: string): void => {
    setProblem(undefined);
    onCommit(next);
  };
  const check = (name: string): string | undefined | Promise<string | undefined> => {
    if (name === '' || vocab?.icons.includes(name) || ownIconOf(icons, name) !== undefined) return undefined;
    if (name.startsWith(OWN_PREFIX)) return texts.noIcon(name);
    return import('./icon-file').then(({ hasIcon }) => hasIcon(name)).then((isThere) => (isThere ? undefined : texts.noIcon(name)));
  };
  const bring = async (files: readonly File[]): Promise<void> => {
    const { names, problems } = await addIconFiles(files, level);
    setProblem(problems[0]);
    const [name] = names;
    if (name !== undefined) onCommit(`${OWN_PREFIX}${name}`);
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1.5">
        {svg !== undefined && <OwnIconThumb svg={svg} className="size-7 border border-line" />}
        <div className="min-w-0 flex-1">
          <Combobox id={id} mono value={value} onCommit={commit} check={check} suggest={iconSuggest(icons, vocab, requestCatalog)} placeholder="db · si:postgresql · aws4:lambda" />
        </div>
        <SvgButton label={texts.useOwn} onFiles={(files) => void bring(files)} className="h-[33px]! flex-none">
          .svg
        </SvgButton>
      </div>
      {problem !== undefined && (
        <p role="alert" className="m-0 text-xs leading-[1.5] break-words text-risk">
          {problem}
        </p>
      )}
    </div>
  );
}
