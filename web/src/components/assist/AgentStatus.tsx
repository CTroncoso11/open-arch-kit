import { useEffect, useState } from 'react';
import type { ApiToken } from '../../api/cloud';
import { updatedLabel } from '../cloud/state';
import { Line } from './marks';
import { collabTexts } from '../../../../src/i18n/collab.ts';

/** After this long without news, the wait also says what to look at. */
export const SLOW_MS = 60_000;
const SHOWN = 5;

/** Whether the agent just authorized has already come in. */
export function AgentWait({ connected, authorized }: { connected: boolean; authorized: boolean }) {
  const t = collabTexts().agentSetup;
  const [slow, setSlow] = useState(false);
  const waiting = authorized && !connected;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);
  return (
    <>
      <p role="status" aria-label={t.checkStep} className={`flex items-center gap-2 ${connected ? 'font-bold text-ok' : ''}`}>
        {connected ? <Line name="check" className="size-4" /> : waiting && <span aria-hidden className="size-3 flex-none animate-spin rounded-full border-2 border-line border-t-brand motion-reduce:animate-none" />}
        {connected ? t.connected : waiting ? t.waiting : t.notYet}
      </p>
      {connected && <p>{t.then}</p>}
      {slow && (
        <div className="rounded-md border border-line bg-soft px-3 py-2.5">
          <p className="font-bold text-navy">{t.slow}</p>
          <ul className="mt-1 list-disc pl-4">
            {t.checks.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** The agents that already came in, the last one first. */
export function KnownAgents({ tokens }: { tokens: readonly ApiToken[] }) {
  const t = collabTexts().agentSetup;
  const seen = tokens.flatMap(({ id, name, lastUsedAt }) => (lastUsedAt ? [{ id, name, lastUsedAt }] : [])).sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));
  if (seen.length === 0) return null;
  return (
    <section aria-labelledby="oak-known-agents" className="flex flex-col gap-1.5 rounded-md border border-line px-3 py-2.5">
      <h3 id="oak-known-agents" className="text-[13px] font-bold text-navy">
        {t.known}
      </h3>
      <ul className="flex flex-col gap-1">
        {seen.slice(0, SHOWN).map(({ id, name, lastUsedAt }) => (
          <li key={id} className="flex items-center gap-2">
            <Line name="check" className="size-3.5 text-ok" />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="text-[11px] text-muted">{t.lastSeen(updatedLabel(lastUsedAt))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
