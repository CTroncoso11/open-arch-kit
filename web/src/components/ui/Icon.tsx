import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { errorText } from '../../api/errors';
import { useUi } from '../../store/ui';

/**
 * Mounts the icon sprite once so <Icon> can reference its symbols by id. It is collapsed, not `display:none`:
 * Chrome does not paint gradients defined inside a display:none SVG, which left gradient icons blank.
 */
export function IconSprite() {
  const [markup, setMarkup] = useState('');
  useEffect(() => {
    void api.sprite().then(
      setMarkup,
      (err: unknown) => {
        setMarkup('');
        useUi.getState().notify(errorText(err), 'bad');
      },
    );
  }, []);
  return <div aria-hidden className="pointer-events-none absolute size-0 overflow-hidden" dangerouslySetInnerHTML={{ __html: markup }} />;
}

export function Icon({ id, color, className = 'size-4' }: { id: string; color?: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`flex-none text-blue ${className}`} style={color ? { color } : undefined}>
      <use href={`#${id}`} />
    </svg>
  );
}
