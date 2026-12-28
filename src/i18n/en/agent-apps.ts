import type { agentAppsEs } from '../es/agent-apps.js';

export const agentAppsEn: typeof agentAppsEs = {
  title: 'In Claude, ChatGPT or Gemini',
  what: 'Paste this address in your app and sign in with your Oak account. There is nothing to install and no key to get: it uses the plan you already have there.',
  address: 'Address',
  where: 'Where do I paste it?',
  apps: [
    { name: 'Claude', how: 'Settings → Connectors → Add custom connector.' },
    { name: 'ChatGPT', how: 'On the web, open chatgpt.com/plugins, press + and add an MCP server. If you do not see it, your plan does not allow it yet.' },
    { name: 'Gemini', how: 'On the web: Settings → Connected apps → Add a custom app. For now Google only gives it in the United States, in English.' },
  ],
  computer: 'On your computer: Claude Code, Codex or Cursor',
};
