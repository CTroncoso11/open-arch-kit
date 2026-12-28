import { afterEach, describe, expect, it } from 'vitest';
import { agentName, setAgentClientName } from './agent-identity.js';

afterEach(() => setAgentClientName(undefined));

describe('agentName', () => {
  it('is plain "Agente" until the client announces itself', () => {
    expect(agentName()).toBe('Agente');
  });

  it('names the MCP client', () => {
    setAgentClientName('  Claude Code ');
    expect(agentName()).toBe('Agente · Claude Code');
  });

  it('prefers OAK_AGENT_NAME and ignores a blank one', () => {
    setAgentClientName('Cursor');
    expect(agentName(' Revisor ')).toBe('Revisor');
    expect(agentName('  ')).toBe('Agente · Cursor');
  });
});
