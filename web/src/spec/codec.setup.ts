import { loadCodecs } from './codec';

/** The app loads the .oak language before any document opens (App.tsx); tests start the same way. */
await loadCodecs();
