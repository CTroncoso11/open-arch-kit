import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

/** This machine's IPv4 addresses on the local network (Wi-Fi, Ethernet, Tailscale…). */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((n) => n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
}

export function openUrl(url: string): void {
  const [cmd, args]: [string, string[]] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  /** No browser (a server, a container): the caller also prints the address. */
  child.on('error', () => undefined);
  child.unref();
}
