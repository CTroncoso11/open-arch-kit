import { CONNECTOR_SITES, type ConnectorSite } from '../../../../../src/cloud-api.ts';
import { slug } from 'oak-format/engine/names.js';

export const SITE_GROUPS = ['live', 'link', 'own'] as const;
export type SiteGroup = (typeof SITE_GROUPS)[number];
/** What the other place ends up with. */
export type Delivery = 'live' | 'link' | 'file' | 'copy';
export type SiteId = ConnectorSite | 'github' | 'obsidian';

export interface Site {
  id: SiteId;
  group: SiteGroup;
  gives: Delivery;
}

/** Every place of the panel, in the order of the list. A new place to paste in is one more line here and its texts. */
export const SITES: readonly Site[] = [
  { id: 'notion', group: 'live', gives: 'live' },
  { id: 'confluence', group: 'live', gives: 'live' },
  { id: 'web', group: 'live', gives: 'live' },
  { id: 'slack', group: 'link', gives: 'link' },
  { id: 'teams', group: 'link', gives: 'link' },
  { id: 'jira', group: 'link', gives: 'link' },
  { id: 'github', group: 'own', gives: 'file' },
  { id: 'obsidian', group: 'own', gives: 'copy' },
];

/** Whether the place takes the link of the page to view, which the server makes and remembers. */
export const takesLink = (id: SiteId): id is ConnectorSite => (CONNECTOR_SITES as readonly SiteId[]).includes(id);

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (c) => HTML_ESCAPES[c] ?? c);

export const svgName = (title: string): string => `${slug(title)}.svg`;

/** What the person pastes: the address, or the HTML that shows it. */
export const pasteText = (site: ConnectorSite, url: string, title: string): string =>
  site === 'web' ? `<iframe src="${escapeHtml(url)}" title="${escapeHtml(title)}" width="100%" height="420" style="border:0" loading="lazy" allowfullscreen></iframe>` : url;

/** The Markdown line that shows the downloaded SVG. */
export const pictureLine = (title: string): string => `![${title.replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')}](${svgName(title)})`;
