import { saveBlob } from '../../export/save-blob';

/** Saves the text on screen (with what was typed and never reached the server) as a file. */
export function downloadText(text: string, name: string): void {
  saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
}
