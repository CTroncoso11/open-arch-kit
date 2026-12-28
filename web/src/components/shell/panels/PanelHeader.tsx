import { createContext, useContext, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { Glyph } from '../../ui/Glyph';

type Slot = 'lead' | 'title' | 'info' | 'actions' | 'strip';
type Slots = Readonly<Record<Slot, HTMLElement | null>>;
const EMPTY: Slots = { lead: null, title: null, info: null, actions: null, strip: null };

/** The handle of a sheet reaches under the head for the finger: what can be pressed there stays over it. */
const OVER_HANDLE = '[&_:is(button,input,textarea,select,a)]:relative [&_:is(button,input,textarea,select,a)]:z-2';

const HeaderSlots = createContext<Slots | undefined>(undefined);

/** Puts its children in the header of the card that holds the panel; where they are written when there is no card. */
function InHeader({ slot, children }: { slot: Slot; children: ReactNode }) {
  const slots = useContext(HeaderSlots);
  if (!slots) return children;
  const element = slots[slot];
  return element && createPortal(children, element);
}

/** The button that goes back from one thing of a panel to its list, before the name. */
export const PanelLead = ({ children }: { children: ReactNode }) => <InHeader slot="lead">{children}</InHeader>;

/** What is open in the panel, in the place of the name of the panel: a field to change it, or a text. */
export const PanelTitle = ({ children }: { children: ReactNode }) => <InHeader slot="title">{children}</InHeader>;

/** What stays in sight under the name while the rest goes up and down, also when a sheet is at its lowest. */
export const PanelStrip = ({ children }: { children: ReactNode }) => <InHeader slot="strip">{children}</InHeader>;

/** What a panel says under its name: how many things it has, or the file it is about. */
export const PanelInfo = ({ children }: { children: ReactNode }) => <InHeader slot="info">{children}</InHeader>;

/** The buttons of a panel beside the one that closes it. */
export const PanelActions = ({ children }: { children: ReactNode }) => <InHeader slot="actions">{children}</InHeader>;

export interface PanelFrameProps {
  title: string;
  /** The name of the button that closes it, when «close» and the title are not enough. */
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
}

/** What a sheet of a phone adds to the head of a panel. */
export interface SheetHead {
  /** All that stays in sight when the sheet is at its lowest. */
  head: Ref<HTMLDivElement>;
  /** What is dragged. */
  grip: Ref<HTMLDivElement>;
  handle: ReactNode;
}

interface PanelFrameInput extends PanelFrameProps {
  sheet?: SheetHead;
  /** Only the head is in sight: nothing under it can be used. */
  isFolded?: boolean;
  /** Without its head: the keyboard of a phone leaves room only for what is written. */
  isBare?: boolean;
}

/** On a short phone the head of the data gives its room to the list, so that two rows are in sight. */
const SHORT_HEAD =
  '[@media(max-height:700px)]:group-has-[[data-kind-chips]]/head:-mb-1 [@media(max-height:700px)]:group-has-[[data-kind-chips]]/head:min-h-11 [@media(max-height:700px)]:group-has-[[data-kind-chips]]/head:pb-0';

/** The only header of a panel, with its name and the button that closes it, over what the panel shows. */
export function PanelFrame({ title, closeLabel = shellTexts().panels.close(title), onClose, sheet, isFolded = false, isBare = false, children }: PanelFrameInput) {
  const [slots, setSlots] = useState(EMPTY);
  const [refs] = useState(() => {
    const refOf = (slot: Slot) => (element: HTMLElement | null) => setSlots((now) => (now[slot] === element ? now : { ...now, [slot]: element }));
    return { lead: refOf('lead'), title: refOf('title'), info: refOf('info'), actions: refOf('actions'), strip: refOf('strip') };
  });
  return (
    <HeaderSlots value={slots}>
      <div ref={sheet?.head} data-panel-head hidden={isBare} className={`group/head flex-none border-b has-[[data-panel-strip]:not(:empty)]:border-transparent ${isFolded ? 'border-transparent' : 'border-line'}`}>
        <div ref={sheet?.grip} className={sheet ? 'touch-none select-none [&_:is(input,textarea)]:select-text' : ''}>
          {sheet?.handle}
          <header data-panel-header className={`flex min-h-[52px] items-center gap-1.5 pr-2 pl-4 text-ink has-[[data-panel-lead]:not(:empty)]:pl-2 ${sheet ? `pb-2 ${SHORT_HEAD} ${OVER_HANDLE}` : 'py-1.5'}`}>
            <div ref={refs.lead} data-panel-lead className="flex flex-none empty:hidden" />
            <div className="min-w-0 flex-1">
              <div ref={refs.title} className="peer min-w-0 truncate has-[input]:overflow-visible text-[15px] leading-5 font-black empty:hidden pointer-coarse:text-base pointer-coarse:leading-5" />
              <h2 className="truncate text-[15px] leading-5 font-black peer-[:not(:empty)]:sr-only pointer-coarse:text-base pointer-coarse:leading-5">{title}</h2>
              <div ref={refs.info} className="flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-muted empty:hidden pointer-coarse:text-[13px]" />
            </div>
            <div ref={refs.actions} className="flex flex-none items-center gap-1.5 empty:hidden" />
            <button
              type="button"
              aria-label={closeLabel}
              data-tip={closeLabel}
              onClick={onClose}
              className="grid size-8 flex-none cursor-pointer place-items-center rounded-[10px] transition-colors duration-150 hover:bg-ink/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:size-11 pointer-coarse:rounded-[15px]"
            >
              <Glyph name="close" />
            </button>
          </header>
        </div>
        <div ref={refs.strip} data-panel-strip className="empty:hidden" />
      </div>
      <div
        data-panel-body
        inert={isFolded}
        className={`grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] [&>*]:border-0 ${isFolded ? 'invisible transition-[visibility] duration-500' : ''}`}
      >
        {children}
      </div>
    </HeaderSlots>
  );
}
