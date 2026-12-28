import { serverTexts } from 'oak-format/engine/i18n/server.js';

export const AGENT_ID = 'agent';
export const AGENT_COLOR = '#6d4bb0';

let clientName: string | undefined;

/** Records the name the MCP client announced at initialize ("Claude Code", "Cursor"…); blank clears it. */
export function setAgentClientName(name: string | undefined): void {
  clientName = name?.trim() || undefined;
}

export const agentClientName = (): string | undefined => clientName;

/** What other people see: OAK_AGENT_NAME when set, else "Agente · <client name>", else "Agente". */
export function agentName(envName?: string): string {
  const fixed = envName?.trim();
  if (fixed) return fixed;
  const name = serverTexts().presence.agentName;
  return clientName ? `${name} · ${clientName}` : name;
}
