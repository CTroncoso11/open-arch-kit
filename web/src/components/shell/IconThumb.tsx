import atlassianSvg from 'simple-icons/icons/atlassian.svg?raw';
import bitbucketSvg from 'simple-icons/icons/bitbucket.svg?raw';
import confluenceSvg from 'simple-icons/icons/confluence.svg?raw';
import jiraSvg from 'simple-icons/icons/jira.svg?raw';
import jirasoftwareSvg from 'simple-icons/icons/jirasoftware.svg?raw';
import opsgenieSvg from 'simple-icons/icons/opsgenie.svg?raw';
import statuspageSvg from 'simple-icons/icons/statuspage.svg?raw';
import trelloSvg from 'simple-icons/icons/trello.svg?raw';
import type { IconBody } from '../../../../src/model/index.ts';
import { useIcons } from '../../store/icons';

const LIGHT_SURFACE = 'bg-[#fff]';

function bodyFromSvg(svg: string): IconBody {
  const vb = svg.match(/viewBox="([^"]+)"/)?.[1] ?? '0 0 24 24';
  const inner = svg
    .slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'))
    .replace(/<title>[\s\S]*?<\/title>/, '')
    .trim();
  return { vb, body: `<g fill="#1e1a16">${inner}</g>` };
}

const BRAND_BODIES: Readonly<Record<string, IconBody>> = {
  'si:atlassian': bodyFromSvg(atlassianSvg),
  'si:bitbucket': bodyFromSvg(bitbucketSvg),
  'si:confluence': bodyFromSvg(confluenceSvg),
  'si:jira': bodyFromSvg(jiraSvg),
  'si:jirasoftware': bodyFromSvg(jirasoftwareSvg),
  'si:opsgenie': bodyFromSvg(opsgenieSvg),
  'si:statuspage': bodyFromSvg(statuspageSvg),
  'si:trello': bodyFromSvg(trelloSvg),
};

export function IconThumb({
  name,
  title,
  body,
  className = 'size-7',
  decorative = false,
}: {
  name?: string;
  title: string;
  body?: IconBody;
  className?: string;
  decorative?: boolean;
}) {
  const stored = useIcons((s) => (name ? s.bodies[name] : undefined));
  const shown = body ?? stored ?? (name ? BRAND_BODIES[name] : undefined);
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': title };
  const surfaceClass = `${className} flex-none rounded-sm ${LIGHT_SURFACE}`;
  if (!shown) {
    return (
      <svg viewBox="0 0 24 24" {...a11y} className={surfaceClass}>
        <rect x="3" y="3" width="18" height="18" rx="4" className="animate-pulse fill-[#fbeadc]" />
      </svg>
    );
  }
  return (
    <svg
      viewBox={shown.vb}
      {...a11y}
      className={surfaceClass}
      dangerouslySetInnerHTML={{ __html: shown.body }}
    />
  );
}
