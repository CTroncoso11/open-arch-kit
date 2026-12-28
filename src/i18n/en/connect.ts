import type { connectEs } from '../es/connect.js';

export const connectEn: typeof connectEs = {
  usage: `Usage: open-arch-kit connect [--to URL | --local] [--agent claude|codex|cursor] [--print]

Connects your agents (Claude Code, Codex, Cursor) to the editor. It opens the browser so you can authorize it.

  --to URL     another editor, for example http://127.0.0.1:4900
  --local      only the files of this computer, without an account
  --agent A    only that agent (by default, all that are installed)
  --print      shows the settings, to paste them in another program`,
  badUrl: (url: string) => `--to is not a valid address: ${url}`,
  localOrTo: 'Use --local or --to, not both.',
  badAgent: (list: string) => `--agent takes: ${list}.`,
  noAgents: 'Claude Code, Codex or Cursor were not found on this computer. For another program, run the command again with --print.',
  noProgram: (name: string) => `The program “${name}” was not found on this computer.`,
  badSettings: (file: string) => `${file} is not valid JSON; it was not changed. Fix it, or run the command again with --print.`,
  unreachable: (url: string, reason: string) => `Could not connect to ${url}: ${reason}`,
  notAnEditor: (url: string) => `${url} did not answer like an Oak editor.`,
  refused: (url: string, status: number) => `${url} did not accept the connection (HTTP ${status}).`,
  openPage: (page: string) => `Authorize the connection in your browser. If it does not open, go to:\n  ${page}`,
  code: (code: string) => `Check that the page shows this code: ${code}`,
  expired: 'The authorization expired or was cancelled. Run the command again.',
  pasteSettings: 'Add this to the MCP settings of your program.',
  hasToken: 'It has your token: do not share it.',
  ready: (agent: string) => `✓ ${agent} is set up.`,
  failed: (agent: string, reason: string) => `✗ ${agent} could not be set up: ${reason}`,
  restart: 'Now restart your agent.',
  page: {
    title: 'Connect your agent',
    asks: (agents: string, computer: string) => `Asking to enter your account: ${agents}${computer ? `, from the computer ${computer}` : ''}.`,
    can: 'It will be able to read, create and edit your diagrams. You can take the access away at any time, in Tokens.',
    account: (name: string) => `Your account: ${name}`,
    sameCode: 'Authorize only if your terminal shows this same code:',
    approve: 'Authorize',
    approving: 'Authorizing…',
    cancel: 'Cancel',
    done: 'Authorized',
    doneNext: 'Go back to your terminal, and restart your agent when it says so. You can close this page.',
  },
};
