import { useEffect, useMemo, useRef, useState } from 'react';
import { entriesOf, useOpenPlace, isReady, selectedRefs, useAssist, type AssistEntry } from '../../store/assist';
import { useCodec, useDoc, useParsedDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { isCoarse, useLayout } from '../../store/ui';
import { useMode } from '../../sync/mode';
import { PanelCard } from '../shell/panels/PanelCard';
import { PanelActions, PanelInfo } from '../shell/panels/PanelHeader';
import { useKept } from '../shell/panels/presence';
import { Sheet } from '../shell/panels/Sheet';
import { Button } from '../ui/Button';
import { Kbd } from '../ui/Kbd';
import type { QuickAction } from './actions';
import { Composer } from './Composer';
import { EntryCard } from './EntryCard';
import { ProposalBar } from './ProposalBar';
import { takeLastSeen } from './proposal-view';
import { Spend } from './Spend';
import { stepText } from './StepList';
import { usePlace } from './place';
import { useFollowEnd } from './useFollowEnd';
import { useFileDrop, usePictures, type Pictures } from './usePictures';
import { collabTexts } from '../../../../src/i18n/collab.ts';


const close = (): void => useAssist.getState().setOpen(false);

/** In-editor AI assistant (Ctrl/Cmd+J): a conversation about the open diagram, with each change to look at before it is applied as one undo step. */
export function AssistPanel() {
  return (
    <>
      <Panel />
      <ProposalBar />
    </>
  );
}

function Panel() {
  const place = usePlace();
  const { mobile } = useLayout();
  const [prompt, setPrompt] = useState('');
  const pictures = usePictures();
  const { shown, isLeaving, forget } = useKept(useAssist((s) => s.open) ? place : undefined);
  if (!shown) return null;
  const t = collabTexts().assist;
  const frame = { title: t.title, closeLabel: t.close, opener: 'assist', onClose: close, isLeaving, onGone: forget } as const;
  const content = <Assistant prompt={prompt} setPrompt={setPrompt} pictures={pictures} />;
  if (mobile) return <Sheet {...frame}>{content}</Sheet>;
  return (
    <PanelCard {...frame} {...shown} side="right" origin="top-right" level="drawer">
      {content}
    </PanelCard>
  );
}

/** For who does not see the list: what it is doing now, and when it ends. */
function newsOf(last: AssistEntry | undefined): string {
  const t = collabTexts().assist;
  if (!last || last.status === 'error' || last.status === 'past') return '';
  if (last.status !== 'pending') return t.finished;
  const step = last.steps.at(-1);
  return step ? stepText(step) : t.thinking;
}

function ConnectFirst({ onConnect }: { onConnect: () => void }) {
  const t = collabTexts().assist;
  const files = useMode((s) => s.mode === 'files');
  return (
    <div className="flex flex-none flex-col gap-2.5 border-b border-line bg-soft px-3 py-3 text-xs leading-normal text-ink">
      <p>{files ? t.notConnectedFiles : t.notConnected}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" aria-haspopup="dialog" onClick={onConnect}>
          {t.connect}
        </Button>
        <Button aria-haspopup="dialog" onClick={() => useAssist.getState().setConnecting('agent')}>
          {t.connectAgent}
        </Button>
      </div>
    </div>
  );
}

/** What is chosen on the canvas, as the assistant will be told. */
function useSelectedRefs(): string[] {
  const doc = useParsedDoc();
  const selection = useSelection((s) => s.selection);
  return useMemo(() => selectedRefs(selection, doc), [selection, doc]);
}

interface AssistantProps {
  prompt: string;
  setPrompt: (prompt: string) => void;
  pictures: Pictures;
}

function Assistant({ prompt, setPrompt, pictures }: AssistantProps) {
  const t = collabTexts().assist;
  const file = useDoc((s) => s.file);
  const history = useAssist((s) => s.history);
  const place = useOpenPlace();
  const entries = useMemo(() => entriesOf(history, place), [history, place]);
  const editable = useCodec().editable;
  const files = useMode((s) => s.mode === 'files');
  const ready = useAssist((s) => isReady(s.settings, s.keys));
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useFollowEnd<HTMLDivElement>(entries);
  const drop = useFileDrop((dropped) => void pictures.add(dropped));
  const pending = history.find((e) => e.status === 'pending');
  const isStarted = entries.length > 0;

  useEffect(() => {
    const seen = takeLastSeen();
    const back = seen === undefined ? null : list.box.current?.querySelector<HTMLElement>(`[data-see="${seen}"]`);
    const place = back ?? box.current;
    place?.focus();
    place?.scrollIntoView({ block: 'nearest' });
  }, [list.box]);

  const blocked = !file ? t.noFile : !editable ? t.readOnlyFormat : pending && pending.file !== file ? t.busyElsewhere(pending.file) : undefined;
  const connect = (): void => useAssist.getState().setConnecting('editor');
  const send = (text: string): void => {
    const images = pictures.list;
    if (blocked || pending || pictures.isReading || (!text.trim() && images.length === 0)) return;
    if (!ready && !files) return connect();
    list.follow();
    void useAssist.getState().ask(text.trim() || t.pictures.onlyPictures(images.length), images);
    setPrompt('');
    pictures.clear();
    // On a phone the keyboard would cover what it is doing.
    if (isCoarse()) box.current?.blur();
  };
  const quick = (a: QuickAction): void => {
    if (a.run) return send(a.prompt);
    setPrompt(a.prompt);
    box.current?.focus();
  };

  return (
    <aside aria-label={t.title} {...drop.handlers} className="relative flex min-h-0 min-w-0 flex-col overflow-y-auto bg-white">
      <PanelInfo>
        <span className="pointer-coarse:hidden">
          <Kbd>Ctrl+J</Kbd>
        </span>
        {(entries.length > 1 || pending) && <Spend entries={entries} what="total" />}
      </PanelInfo>
      {isStarted && (
        <PanelActions>
          <Button variant="ghost" disabled={pending !== undefined} onClick={useAssist.getState().clearHistory}>
            {t.clear}
          </Button>
        </PanelActions>
      )}
      {!ready && <ConnectFirst onConnect={connect} />}
      <div ref={list.box} onScroll={list.onScroll} className={`flex min-h-20 flex-1 max-sm:min-h-12 flex-col overflow-auto overscroll-contain px-3 py-3 ${ready || isStarted ? '' : 'max-sm:hidden'}`}>
        {isStarted ? (
          <ol aria-label={t.history} className="flex flex-col gap-5">
            {entries.map((e) => (
              <EntryCard key={e.id} entry={e} isLast={e === entries.at(-1)} />
            ))}
          </ol>
        ) : (
          <p className="m-auto max-w-[34ch] py-2 text-center text-xs leading-relaxed text-muted pointer-coarse:text-[13px]">{t.empty}</p>
        )}
      </div>
      <p role="status" className="sr-only">
        {newsOf(entries.at(-1))}
      </p>
      <Composer
        box={box}
        prompt={prompt}
        setPrompt={setPrompt}
        pictures={pictures}
        selection={useSelectedRefs()}
        blocked={blocked}
        isBusy={pending !== undefined}
        hasBegun={pending !== undefined && (pending.steps.length > 0 || pending.said !== '')}
        isReady={ready}
        isStarted={isStarted}
        onSend={send}
        onQuick={quick}
        onConnect={connect}
      />
      {drop.isOver && (
        <div className="pointer-events-none absolute inset-2 z-10 grid animate-fade place-items-center rounded-xl border-2 border-dashed border-brand bg-white/90 text-[13px] font-bold text-ink">{t.pictures.drop}</div>
      )}
    </aside>
  );
}
