const PLUGIN_ID = 'oak-diagrams';
/** Opens the page of the plugin inside the app: Obsidian's own store uses it, but its help does not list it. */
export const PLUGIN_IN_APP = `obsidian://show-plugin?id=${PLUGIN_ID}`;
export const PLUGIN_ON_WEB = `https://community.obsidian.md/plugins/${PLUGIN_ID}`;

/** A note's text with the diagram in an `oak` block; the fence is longer than any run of backticks inside. */
export function noteText(oak: string): string {
  const longest = Math.max(2, ...[...oak.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}oak\n${oak.trimEnd()}\n${fence}\n`;
}

/** Characters that a note's name cannot have in Obsidian or in a file system. */
const NOT_IN_NAMES = /[\\/:*?"<>|#^[\]\u0000-\u001f]+/g;

/** Asks Obsidian for a new note with what is in the clipboard. */
export function newNoteUrl(title: string): string {
  const name = title.replace(NOT_IN_NAMES, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || 'Oak';
  return `obsidian://new?name=${encodeURIComponent(name)}&clipboard=true`;
}
