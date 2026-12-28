import { useState, type ReactNode } from 'react';
import { connectCommand } from '../../../../src/connect/contract.ts';
import { useMode } from '../../sync/mode';
import { AgentApps } from './AgentApps';
import { AgentWait, KnownAgents } from './AgentStatus';
import { CopyLine } from './CopyLine';
import { Line } from './marks';
import { useLiveTokens } from './useLiveTokens';
import { agentAppsTexts } from '../../../../src/i18n/agent-apps.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';

interface StepProps {
  n: number;
  title: string;
  done?: boolean;
  children?: ReactNode;
}

function Step({ n, title, done = false, children }: StepProps) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className={`grid size-6 flex-none place-items-center rounded-full border text-[11px] font-bold tabular-nums ${done ? 'border-ok text-ok' : 'border-steel text-navy'}`}>
        {done ? <Line name="check" className="size-3.5" /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
        <span className="text-[13px] font-bold text-navy">{title}</span>
        {children}
      </div>
    </li>
  );
}

/** How a coding agent of the user (Claude Code, Codex, Cursor…) gets to these diagrams: one command, and a yes in the browser. */
export function AgentForm() {
  const t = collabTexts().agentSetup;
  const mode = useMode((s) => s.mode);
  const hasApps = useMode((s) => s.apps);
  const [copied, setCopied] = useState(false);
  const hasAccount = mode === 'cloud';
  const { known, fresh } = useLiveTokens(hasAccount);
  const authorized = fresh.length > 0;
  const connected = fresh.some(({ lastUsedAt }) => lastUsedAt !== null);
  const command = connectCommand(mode === 'files' ? undefined : location.origin);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-5 py-4 text-xs leading-normal text-ink">
      <p className="max-w-[65ch]">{t.what}</p>
      {!authorized && <KnownAgents tokens={known} />}
      {hasApps && <AgentApps />}
      {hasApps && <h3 className="text-[13px] font-bold text-navy">{agentAppsTexts().computer}</h3>}
      <ol className="flex flex-col gap-5">
        <Step n={1} title={t.pasteCommand} done={copied || authorized}>
          <CopyLine label={t.setup} text={command} onCopied={() => setCopied(true)} />
          <p className="text-[11px] text-muted">{t.finds}</p>
        </Step>
        {hasAccount && (
          <Step n={2} title={t.authorize} done={authorized}>
            <p>{t.authorizeHow}</p>
          </Step>
        )}
        <Step n={hasAccount ? 3 : 2} title={t.restart} done={connected}>
          {hasAccount ? <AgentWait connected={connected} authorized={authorized} /> : <p>{t.then}</p>}
        </Step>
      </ol>
      <details className="text-[11px] text-muted">
        <summary className="cursor-pointer font-bold text-blue focus-visible:outline-2 focus-visible:outline-brand">{t.otherProgram}</summary>
        <p className="mt-1.5">{t.otherHow}</p>
        <code className="mt-1 block font-mono break-words text-ink">{command} --print</code>
      </details>
    </div>
  );
}
