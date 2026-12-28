import type { ImagePart } from '../../../../src/assist/chat.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { Glyph } from '../ui/Glyph';
import { urlOf } from './pictures';

interface ThumbsProps {
  images: readonly ImagePart[];
  onRemove?: (index: number) => void;
}

/** Small images in a row; with `onRemove`, each one can be taken away. */
export function Thumbs({ images, onRemove }: ThumbsProps) {
  const t = collabTexts().assist.pictures;
  if (images.length === 0) return null;
  return (
    <ul aria-label={t.list} className={`flex flex-wrap ${onRemove ? 'gap-2.5 pt-1.5 pointer-coarse:gap-4' : 'justify-end gap-1.5'}`}>
      {images.map((image, i) => (
        <li key={i} className="relative">
          <img src={urlOf(image)} alt={t.name(i + 1)} className="size-14 rounded-[10px] border border-line bg-white object-cover" />
          {onRemove && (
            <button
              type="button"
              aria-label={t.remove(i + 1)}
              data-tip={t.remove(i + 1)}
              onClick={() => onRemove(i)}
              className="absolute -top-1.5 -right-1.5 grid size-5 cursor-pointer place-items-center rounded-full bg-navy text-white before:absolute before:-inset-0.5 hover:bg-blue focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand pointer-coarse:-top-2 pointer-coarse:-right-2 pointer-coarse:size-6 pointer-coarse:before:-inset-2.5"
            >
              <Glyph name="close" className="size-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
