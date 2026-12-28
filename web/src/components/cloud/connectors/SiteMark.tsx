import confluence from 'simple-icons/icons/confluence.svg?raw';
import github from 'simple-icons/icons/github.svg?raw';
import jira from 'simple-icons/icons/jira.svg?raw';
import notion from 'simple-icons/icons/notion.svg?raw';
import obsidian from 'simple-icons/icons/obsidian.svg?raw';
import { pathOf } from '../../assist/marks';
import type { SiteId } from './sites';

const BRANDS = {
  notion: pathOf(notion),
  confluence: pathOf(confluence),
  jira: pathOf(jira),
  github: pathOf(github),
  obsidian: pathOf(obsidian),
} as const;

const isBrand = (site: SiteId): site is keyof typeof BRANDS => site in BRANDS;

/** Own drawings: the logos of Slack and Teams need a review of their rules first. */
const LINES = {
  slack: 'M9 4 7 20M17 4l-2 16M4 9h16M3 15h16',
  teams: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.3M18.5 14.6c1.9.9 3 2.8 3 5.4',
  web: 'M8 6l-6 6 6 6M16 6l6 6-6 6',
} as const;

export function SiteMark({ site }: { site: SiteId }) {
  return (
    <span aria-hidden="true" className="inline-flex size-7 flex-none items-center justify-center rounded-lg bg-packet-soft text-packet">
      {isBrand(site) ? (
        <svg viewBox="0 0 24 24" className="size-[17px] fill-current">
          <path d={BRANDS[site]} />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-[17px] fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d={LINES[site]} />
        </svg>
      )}
    </span>
  );
}
