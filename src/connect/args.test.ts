import { describe, expect, it } from 'vitest';
import { parseConnectArgs } from './args.js';

describe('arguments of connect', () => {
  it('goes to the online editor by default, and to local files with --local', () => {
    expect(parseConnectArgs([])).toEqual({ url: 'https://editor.openarchkit.dev', print: false });
    expect(parseConnectArgs(['--local', '--agent', 'codex'])).toEqual({ url: undefined, print: false, agent: 'codex' });
    expect(parseConnectArgs(['--help'])).toBeUndefined();
  });

  it('keeps the address of the server and nothing else of the URL', () => {
    expect(parseConnectArgs(['--to', 'http://127.0.0.1:4900/'])?.url).toBe('http://127.0.0.1:4900');
    expect(parseConnectArgs(['--to', 'https://oak.example/team/?a=1#/d/x'])?.url).toBe('https://oak.example/team');
    expect(parseConnectArgs(['--to', 'http://[::1]:4900'])?.url).toBe('http://[::1]:4900');
  });

  it.each(['nope', 'file:///etc/passwd', 'https://user:pass@oak.example', 'https://oak.example/%22%20&calc'])('refuses %s', (url) => {
    expect(() => parseConnectArgs(['--to', url])).toThrow('--to');
  });

  it('refuses options that fight, and unknown agents', () => {
    expect(() => parseConnectArgs(['--local', '--to', 'http://a.b'])).toThrow('--local');
    expect(() => parseConnectArgs(['--agent', 'other'])).toThrow('claude, codex, cursor');
  });
});
