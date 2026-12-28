import { agentAppsTexts } from '../../../../src/i18n/agent-apps.ts';
import { CopyLine } from './CopyLine';

/** How an app of the internet gets to these diagrams, with the plan that the person has there: an address, and a yes in the browser. */
export function AgentApps() {
  const t = agentAppsTexts();
  return (
    <section aria-labelledby="oak-agent-apps" className="flex flex-col gap-2 border-b border-line pb-5">
      <h3 id="oak-agent-apps" className="text-[13px] font-bold text-navy">
        {t.title}
      </h3>
      <p className="max-w-[65ch]">{t.what}</p>
      <CopyLine label={t.address} text={`${location.origin}/mcp`} />
      <details className="text-[11px] text-muted">
        <summary className="cursor-pointer font-bold text-blue focus-visible:outline-2 focus-visible:outline-brand">{t.where}</summary>
        <dl className="mt-1.5 flex flex-col gap-1.5">
          {t.apps.map(({ name, how }) => (
            <div key={name}>
              <dt className="font-bold text-ink">{name}</dt>
              <dd>{how}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
