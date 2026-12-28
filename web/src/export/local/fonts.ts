import { panelTexts } from 'oak-format/engine/i18n/panel.js';

/** The Lato faces served from /fonts/, matching web/public/fonts/lato.json. */
interface LatoFace {
  file: string;
  weight: number;
  unicodeRange: string;
}

const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';

const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

const FACES: readonly LatoFace[] = [
  { file: 'lato-400-latin-ext.woff2', weight: 400, unicodeRange: LATIN_EXT },
  { file: 'lato-400.woff2', weight: 400, unicodeRange: LATIN },
  { file: 'lato-700-latin-ext.woff2', weight: 700, unicodeRange: LATIN_EXT },
  { file: 'lato-700.woff2', weight: 700, unicodeRange: LATIN },
  { file: 'lato-900-latin-ext.woff2', weight: 900, unicodeRange: LATIN_EXT },
  { file: 'lato-900.woff2', weight: 900, unicodeRange: LATIN },
];

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function face(font: LatoFace): Promise<string> {
  const response = await fetch(`/fonts/${font.file}`);
  if (!response.ok) throw new Error(panelTexts().export.fontFailed(font.file));
  const base64 = toBase64(new Uint8Array(await response.arrayBuffer()));
  return `@font-face{font-family:'Lato';font-style:normal;font-weight:${font.weight};font-display:swap;src:url(data:font/woff2;base64,${base64}) format('woff2');unicode-range:${font.unicodeRange};}`;
}

let cached: Promise<string> | undefined;

/** The Lato @font-face rules with the font files embedded, downloaded once. A failed download is not remembered. */
export function fontFaceCss(): Promise<string> {
  if (cached !== undefined) return cached;
  const pending = Promise.all(FACES.map(face))
    .then((faces) => faces.join('\n'))
    .catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
  cached = pending;
  return pending;
}
