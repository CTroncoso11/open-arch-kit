import type { ReactNode } from 'react';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import type { SiteId } from './sites';

interface SketchProps {
  site: SiteId;
  title: string;
  /** The address of the page to view, when there is one. */
  url: string | undefined;
  /** Blob URL of the person's own diagram as an SVG; undefined while it is drawn or when it failed. */
  picture: string | undefined;
  failed: boolean;
}

const Bar = ({ className }: { className: string }) => <span className={`block h-1.5 flex-none rounded bg-line ${className}`} />;

const Title = ({ children, className = 'text-[13px]' }: { children: string; className?: string }) => (
  <strong className={`flex-none truncate font-bold ${className}`}>{children}</strong>
);

/** As high with an address as without one, so the diagram keeps its size when the link is made. */
const Address = ({ url }: { url: string | undefined }) => (
  <span className="flex h-4 flex-none items-center text-[11px]">{url ? <span className="truncate text-table underline">{url}</span> : <Bar className="w-2/5" />}</span>
);

const RESULT = 'flex-none text-[11px] leading-tight text-muted';

/** Who writes in a chat: a picture and a name, without a name. */
const Message = () => (
  <span className="flex flex-none items-center gap-1.5">
    <span className="size-5 rounded-md bg-line" />
    <Bar className="w-12" />
  </span>
);

/** The light paper of the diagram. The image is out of the flow: its own size never pushes the paper past the frame. */
function Paper({ picture, failed }: Pick<SketchProps, 'picture' | 'failed'>) {
  const texts = connectorsTexts();
  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center rounded-lg border border-[#e3dfda] bg-[#fcfaf7] text-center text-[11px] text-[#655f59]">
      {picture && !failed ? (
        <div className="absolute inset-1.5">
          <img src={picture} alt="" draggable={false} className="size-full object-contain" />
        </div>
      ) : (
        <span>{failed ? texts.sketchFailed : texts.sketchLoading}</span>
      )}
    </div>
  );
}

function place(site: SiteId, title: string, url: string | undefined, paper: ReactNode): ReactNode {
  switch (site) {
    case 'notion':
      return (
        <div className="flex h-full flex-col gap-2 px-[10%] py-3">
          <Title className="text-[15px]">{title}</Title>
          <Bar className="w-2/3" />
          {paper}
        </div>
      );
    case 'confluence':
      return (
        <div className="flex h-full">
          <div className="flex w-[24%] flex-none flex-col gap-2 border-r border-line bg-soft p-3">
            <Bar className="w-4/5" />
            <Bar className="w-full" />
            <Bar className="w-2/3" />
            <Bar className="w-5/6" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
            <Bar className="w-1/3" />
            <Title>{title}</Title>
            {paper}
          </div>
        </div>
      );
    case 'web':
      return (
        <div className="flex h-full flex-col">
          <div className="flex flex-none items-center gap-1.5 border-b border-line bg-soft px-2.5 py-1.5">
            <span className="size-1.5 rounded-full bg-steel" />
            <span className="size-1.5 rounded-full bg-steel" />
            <span className="size-1.5 rounded-full bg-steel" />
            <span className="ml-1 h-3 flex-1 rounded-full bg-white" />
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
            <Bar className="w-1/2" />
            {paper}
          </div>
        </div>
      );
    case 'slack':
    case 'teams':
    case 'jira': {
      const texts = connectorsTexts();
      const who = site === 'jira' ? <Title>{title}</Title> : <Message />;
      return (
        <div className="flex h-full">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 border-r border-line p-3">
            <span className={RESULT}>{texts.withLink}</span>
            {who}
            <Address url={url} />
          </div>
          <div className="flex min-w-0 flex-[1.7] flex-col gap-1.5 p-3">
            <span className={RESULT}>{texts.withImage}</span>
            {who}
            {paper}
          </div>
        </div>
      );
    }
    case 'github':
      return (
        <div className="h-full p-3">
          <div className="flex h-full flex-col rounded-lg border border-line">
            <div className="flex-none rounded-t-lg border-b border-line bg-soft px-3 py-1.5 text-[11px] font-bold">README.md</div>
            <div className="flex min-h-0 flex-1 flex-col p-2">{paper}</div>
          </div>
        </div>
      );
    case 'obsidian':
      return (
        <div className="flex h-full flex-col">
          <div className="flex flex-none border-b border-line bg-soft px-2.5 pt-1.5">
            <Title className="max-w-[70%] rounded-t-lg border border-b-0 border-line bg-white px-2.5 py-1 text-[11px]">{title}</Title>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-3">
            <Title>{title}</Title>
            {paper}
          </div>
        </div>
      );
  }
}

/** A small drawing of the other place, with the person's diagram kept whole on light paper inside it. */
export function Sketch({ site, title, url, picture, failed }: SketchProps) {
  const texts = connectorsTexts();
  return (
    <div role="img" aria-label={texts.sketch(texts.names[site])} className="h-52 flex-none overflow-hidden rounded-xl border border-line bg-white text-ink">
      {place(site, title, url, <Paper picture={picture} failed={failed} />)}
    </div>
  );
}
