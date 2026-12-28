import type { KeyboardEvent } from 'react';
import { useAssist, type ConnectTab } from '../../store/assist';
import { Dialog } from '../ui/Dialog';
import { IconButton } from '../ui/IconButton';
import { AgentForm } from './AgentForm';
import { Line } from './marks';
import { ProviderForm } from './ProviderForm';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const TABS = [
  { id: 'editor', icon: 'chat' },
  { id: 'agent', icon: 'terminal' },
] as const satisfies readonly { id: ConnectTab; icon: string }[];

/** One place to connect an AI: a model that answers inside the editor, or an agent the user already has. */
export function ConnectDialog() {
  const t = collabTexts().connectAi;
  const tab = useAssist((s) => s.connecting);
  const show = (next: ConnectTab | undefined): void => useAssist.getState().setConnecting(next);
  const close = (): void => show(undefined);
  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = tab === 'editor' ? 'agent' : 'editor';
    show(next);
    document.getElementById(`oak-connect-${next}`)?.focus();
  };
  return (
    <Dialog open={tab !== undefined} onClose={close} labelledBy="connectttl" className="w-[min(560px,calc(100vw-20px))] overflow-hidden">
      {tab && (
        <div className="flex max-h-[calc(100dvh-32px)] flex-col">
          <header className="flex items-center gap-2 pt-4 pr-3 pl-5">
            <h2 id="connectttl" className="flex-1 text-base font-bold text-navy">
              {t.title}
            </h2>
            <IconButton label={collabTexts().common.close} variant="ghost" onClick={close}>
              <Line name="close" />
            </IconButton>
          </header>
          <div role="tablist" aria-label={t.title} onKeyDown={move} className="mt-2 grid grid-cols-2 border-b border-line px-5">
            {TABS.map(({ id, icon }) => (
              <button
                key={id}
                id={`oak-connect-${id}`}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls="oak-connect-panel"
                tabIndex={tab === id ? 0 : -1}
                onClick={() => show(id)}
                className={`-mb-px flex cursor-pointer items-start gap-2.5 border-b-2 px-2 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${tab === id ? 'border-action text-navy' : 'border-transparent text-blue hover:bg-soft'}`}
              >
                <Line name={icon} className="mt-px size-4" />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <b className="text-[13px] leading-tight">{t.tabs[id]}</b>
                  <span className="text-[11px] leading-snug text-muted">{t.about[id]}</span>
                </span>
              </button>
            ))}
          </div>
          <div role="tabpanel" id="oak-connect-panel" aria-labelledby={`oak-connect-${tab}`} className="flex min-h-0 flex-1 flex-col">
            {tab === 'editor' ? <ProviderForm onDone={close} /> : <AgentForm />}
          </div>
        </div>
      )}
    </Dialog>
  );
}
