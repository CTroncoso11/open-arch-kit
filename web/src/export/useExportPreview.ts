import { useEffect, useRef, useState } from 'react';
import { errorText } from '../api/errors';
import { useDoc } from '../store/doc';
import { shownPage } from './actions';
import { optionsFor, previewFormat, type ExportChoice } from './formats';
import { exportLocally } from './local/index';

const DEBOUNCE_MS = 250;

export interface ExportPreview {
  url: string | undefined;
  loading: boolean;
  error: string | undefined;
}

const NONE: ExportPreview = { url: undefined, loading: false, error: undefined };

/**
 * A thumbnail of the export with the chosen look (an SVG, animated for moving formats), refreshed as the text or the choice changes.
 * The shown blob URL stays valid until the next one replaces it, so the image never points at a revoked URL.
 */
export function useExportPreview(enabled: boolean, choice: ExportChoice): ExportPreview {
  const file = useDoc((s) => s.file);
  const text = useDoc((s) => s.text);
  const [state, setState] = useState<ExportPreview>(NONE);
  const shown = useRef<string | undefined>(undefined);
  const format = previewFormat(choice.format);
  const { theme, background } = optionsFor({ ...choice, format });

  useEffect(
    () => () => {
      if (shown.current) URL.revokeObjectURL(shown.current);
    },
    [],
  );

  useEffect(() => {
    if (!enabled || !file) return;
    const abort = new AbortController();
    const show = (next: ExportPreview): void => {
      const old = shown.current;
      shown.current = next.url;
      setState(next);
      if (old && old !== next.url) URL.revokeObjectURL(old);
    };
    setState((s) => ({ ...s, loading: true, error: undefined }));
    const timer = setTimeout(() => {
      const page = shownPage();
      exportLocally({
        file,
        text,
        ...(page === undefined ? {} : { page }),
        format,
        options: { theme, background },
        signal: abort.signal,
      }).then(
        ({ blob }) => {
          if (!abort.signal.aborted) show({ url: URL.createObjectURL(blob), loading: false, error: undefined });
        },
        (err: unknown) => {
          if (!abort.signal.aborted) show({ url: undefined, loading: false, error: errorText(err) });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [enabled, file, text, format, theme, background]);

  return enabled ? state : NONE;
}
