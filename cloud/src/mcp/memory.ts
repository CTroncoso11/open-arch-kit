import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The kilobytes of memory in use, as each system tells them of another process. */
const TOLD: Partial<Record<NodeJS.Platform, (pid: number) => Promise<string | undefined>>> = {
  linux: async (pid) => /^VmRSS:\s*(\d+)/m.exec(await readFile(`/proc/${pid}/status`, 'utf8'))?.[1],
  win32: async (pid) => /"([^"]+)"\s*$/.exec((await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true })).stdout)?.[1]?.replace(/\D/g, ''),
};
const byPs = async (pid: number): Promise<string> => (await run('ps', ['-o', 'rss=', '-p', String(pid)])).stdout.trim();

/** The MB of memory that a process of this machine uses; undefined when it is gone. */
export async function memoryOf(pid: number): Promise<number | undefined> {
  const kilobytes = await (TOLD[process.platform] ?? byPs)(pid).catch(() => undefined);
  return kilobytes ? Number(kilobytes) / 1024 : undefined;
}
