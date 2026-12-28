import { useEffect, useState } from 'react';
import type { Picture } from 'oak-format/engine/analysis/types.js';
import { iconSymbols, resolveIcon, type ResolvedIcon } from 'oak-format/engine/icons.js';
import { ownIconKey } from 'oak-format/engine/model/icons/own.js';
import { EASES } from 'oak-format/engine/model/kinds.js';
import { curveOf } from 'oak-format/engine/scene/easing.js';
import { TECH } from 'oak-format/engine/tech.js';
import { bringIcon } from '../../packets/icon-file';
import { OwnIconThumb } from '../../packets/OwnIconThumb';
import { ownIconOf, useOwnIcons } from '../../packets/packet-data';
import { Glyph, type GlyphName } from '../../ui/Glyph';
import { Icon } from '../../ui/Icon';

type GlyphPicture = Extract<Picture, { kind: 'glyph' }>['name'];

const GLYPHS: Record<GlyphPicture, GlyphName> = {
  node: 'rect',
  zone: 'fit',
  text: 'text',
  arrow: 'arrow',
  key: 'tokens',
  word: 'code',
  time: 'clock',
  motion: 'motion',
  packet: 'packet',
  step: 'steps',
  action: 'play',
  table: 'table',
  column: 'panels',
  body: 'body',
  endpoint: 'endpoint',
  data: 'value',
  chart: 'count',
  style: 'styles',
};

/** An icon by its name in a file, or the one of the technology with that name. */
const drawnName = (name: string): string => (resolveIcon(name) ? name : (TECH.get(name)?.icon ?? name));

/** The icons of a library, a brand or a cloud are not in the page: their file comes the first time one is shown. */
function useResolved(name: string): ResolvedIcon | undefined {
  const [, setLoads] = useState(0);
  useEffect(() => {
    let isShown = true;
    bringIcon(name)?.then(
      () => isShown && setLoads((n) => n + 1),
      () => undefined,
    );
    return () => {
      isShown = false;
    };
  }, [name]);
  return resolveIcon(name);
}

function CatalogIcon({ name }: { name: string }) {
  const icon = useResolved(drawnName(name));
  if (!icon) return <Glyph name="shapes" className="size-4 opacity-50" />;
  if (icon.kind === 'local') return <Icon id={icon.id} className="size-5 text-current!" />;
  const use = `<use href="#${icon.id}" width="24" height="24"/>`;
  // Brands and clouds have their own colours, which need paper behind them also on a dark surface.
  return <svg viewBox="0 0 24 24" aria-hidden className="size-5 rounded-sm bg-[#fff] p-px text-[#1e1a16]" dangerouslySetInnerHTML={{ __html: iconSymbols(use) + use }} />;
}

function OwnIcon({ name }: { name: string }) {
  const { icons } = useOwnIcons();
  return <OwnIconThumb svg={ownIconOf(icons, name) ?? ''} className="size-5" />;
}

function EaseCurve({ name }: { name: string }) {
  const [x1, y1, x2, y2] = curveOf(EASES.find((ease) => ease === name) ?? 'smooth');
  return (
    <svg viewBox="-8 -30 116 160" aria-hidden className="size-5 fill-none stroke-current" strokeWidth="11" strokeLinecap="round">
      <path d={`M0 100C${x1 * 100} ${100 - y1 * 100} ${x2 * 100} ${100 - y2 * 100} 100 0`} />
    </svg>
  );
}

function Drawing({ picture }: { picture: Picture }) {
  switch (picture.kind) {
    case 'icon':
      return ownIconKey(picture.name) === undefined ? <CatalogIcon name={picture.name} /> : <OwnIcon name={picture.name} />;
    case 'color':
      return <span data-drop="" className="size-[18px] rounded-[6px_6px_6px_2px] border border-current/25" style={{ background: picture.value }} />;
    case 'ease':
      return <EaseCurve name={picture.name} />;
    case 'glyph':
      return <Glyph name={GLYPHS[picture.name]} />;
  }
}

/** The picture beside a suggestion. It says nothing by itself: the words are beside it. */
export const SuggestionPicture = ({ picture }: { picture: Picture }) => (
  <span aria-hidden className="grid size-5 flex-none place-items-center">
    <Drawing picture={picture} />
  </span>
);
