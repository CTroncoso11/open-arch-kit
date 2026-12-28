import { useCallback, useRef, useState } from 'react';
import { useUi } from '../../store/ui';
import { useMode } from '../../sync/mode';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Segmented } from '../ui/Segmented';
import { useCloudDialog } from './doc-actions';
import { LinksTab } from './LinksTab';
import { ConnectorsTab } from './connectors/ConnectorsTab';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { connectorsTexts } from '../../../../src/i18n/connectors.ts';

const t = collabTexts().share;
const common = collabTexts().common;
const connectors = connectorsTexts();

type ShareTab = 'link' | 'connectors';

const TAB_OPTIONS = [
  { value: 'link', label: connectors.tabs.link },
  { value: 'connectors', label: connectors.tabs.connectors },
] as const;

interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
  docId: string;
}

/** «Compartir»: the links with a role of today and the connectors, in a head that stays while the content scrolls. */
export function ShareDialog({ open, onClose, docId }: ShareDialogProps) {
  const local = useMode((m) => m.mode === 'local');
  const site = useCloudDialog((s) => s.site);
  const [tab, setTab] = useState<ShareTab>(site ? 'connectors' : 'link');
  const [askedSite, setAskedSite] = useState(site);
  if (site !== askedSite) {
    setAskedSite(site);
    if (site) setTab('connectors');
  }
  const toast = useUi((s) => s.toast);
  const toastTone = useUi((s) => s.toastTone);
  const escapeRef = useRef<(() => boolean) | undefined>(undefined);
  const tabsRef = useRef<HTMLDivElement>(null);
  const registerEscape = useCallback((handler: (() => boolean) | undefined) => {
    escapeRef.current = handler;
  }, []);

  /** The button that asks for it goes away with its tab: the focus moves first. */
  const seeLink = (): void => {
    tabsRef.current?.querySelector<HTMLElement>('[role="radio"]')?.focus();
    setTab('link');
  };

  const pickTab = (value: string): void => {
    if (value === 'link' || value === 'connectors') setTab(value);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="sharettl"
      onEscape={() => escapeRef.current?.() ?? false}
      className={`max-h-none max-w-none overflow-hidden ${local ? 'w-[min(460px,calc(100vw-24px))]' : 'w-[min(860px,calc(100vw-24px))]'}`}
    >
      <div className="flex max-h-[calc(100dvh-26px)] flex-col">
        <header className="flex flex-none flex-col gap-2.5 border-b border-line px-5 pt-[18px] pb-3">
          <div className="flex items-center gap-2">
            <h2 id="sharettl" className="text-[15px] font-bold text-navy">
              {t.title}
            </h2>
            {/* The toast of the app stays behind a modal dialog, so its text shows here too. */}
            <p role="status" className={`min-w-0 flex-1 text-right text-xs ${toastTone === 'bad' ? 'text-risk' : 'text-muted'}`}>
              {open && toast}
            </p>
            <Button className="shrink-0" onClick={onClose}>
              {common.close}
            </Button>
          </div>
          {!local && (
            <div ref={tabsRef} className="max-w-[420px]">
              <Segmented label={connectors.tabs.label} options={TAB_OPTIONS} value={tab} onChange={pickTab} />
            </div>
          )}
        </header>
        {open && (tab === 'connectors' && !local ? <ConnectorsTab key={docId} docId={docId} startAt={site} onSeeLink={seeLink} /> : <LinksTab key={docId} docId={docId} registerEscape={registerEscape} />)}
      </div>
    </Dialog>
  );
}
