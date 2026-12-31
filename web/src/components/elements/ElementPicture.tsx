import { useEffect, useMemo, useState } from 'react';
import type { Template } from 'oak-format/engine/model/four/types.js';
import type { VisualKind } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { elementDoc } from '../../../../src/elements/element.ts';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { boxIn, framed, useElementSvg } from './element-svg';

const texts = elementsTexts();
/** Room for the ports and the shadow around the box. */
const PAD = 8;

interface ElementPictureProps {
  template: Template;
  definitions: Definitions;
  kind: VisualKind;
  title: string;
  /** The name of one that comes from a package. */
  packed?: string | undefined;
  className?: string;
}

/** A small picture of an element, with its sample texts. */
export function ElementPicture({ template, definitions, kind, title, packed, className = '' }: ElementPictureProps) {
  const doc = useMemo(() => elementDoc(template, definitions, { kind, title, sub: texts.sampleSub, ref: packed }), [template, definitions, kind, title, packed]);
  const { svg } = useElementSvg(doc);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const box = svg === undefined ? undefined : boxIn(svg);
    if (svg === undefined || !box) return;
    const made = URL.createObjectURL(new Blob([framed(svg, { x: box.x - PAD, y: box.y - PAD, w: box.w + 2 * PAD, h: box.h + 2 * PAD })], { type: 'image/svg+xml' }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [svg]);
  return url === undefined ? <span aria-hidden className={`block rounded bg-soft ${className}`} /> : <img src={url} alt="" draggable={false} className={`block object-contain ${className}`} />;
}
