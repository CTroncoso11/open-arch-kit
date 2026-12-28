#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { setAgentClientName } from './agent-identity.js';
import { closeBrowser } from './browser.js';
import { session } from './mcp/panel.js';
import { createMcpServer } from './mcp/server.js';
import { greetServer } from './mcp/tools-cloud.js';

const server = createMcpServer();
server.server.oninitialized = () => {
  setAgentClientName(server.server.getClientVersion()?.name);
  void greetServer();
};

const transport = new StdioServerTransport();
transport.onclose = () => {
  void closeBrowser();
  void session.live?.close();
};
process.stdin.on('end', () => {
  void closeBrowser().finally(() => process.exit(0));
});
await server.connect(transport);
