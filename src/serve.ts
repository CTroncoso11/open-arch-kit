import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { defaultDataDir } from './brand.js';
import { lanAddresses } from './net.js';
import { ROOT } from './root.js';

export const CLOUD_DIR = join(ROOT, 'cloud');
export const PortSchema = z.coerce.number({ message: '--port debe ser un número.' }).int().min(1).max(65535);
const ModeSchema = z.enum(['local', 'cloud'], { message: '--mode acepta "local" o "cloud".' });

export interface ServeOptions {
  port?: string;
  /** Folder of the local database; default ./.open-arch-kit-data (see defaultDataDir). */
  data?: string;
  /** "cloud" runs guests, Google sign-in and expiry like the public site, still on PGlite in `data`. */
  mode?: string;
  /** Listen on every network interface so others on the LAN or Tailscale can join. */
  lan?: boolean;
}

/** The exact command that installs the server's dependencies, whatever folder the user is in. */
export const cloudInstallCommand = (cloudDir = CLOUD_DIR): string => `npm --prefix "${cloudDir}" install`;

/** Spanish message when cloud/ has no dependencies yet, or undefined when it is ready. */
export function missingCloudDeps(cloudDir = CLOUD_DIR): string | undefined {
  if (!existsSync(cloudDir)) return 'El paquete de npm no trae el servidor colaborativo. Usa "live" para tus archivos, o https://editor.openarchkit.dev para trabajar con otras personas.';
  if (existsSync(join(cloudDir, 'node_modules', 'tsx'))) return undefined;
  return `Faltan las dependencias del servidor colaborativo. Instálalas una vez con:\n\n  ${cloudInstallCommand(cloudDir)}\n`;
}

/**
 * Runs the collaborative server of cloud/ (NestJS, run with its own tsx) as a child process that shares this terminal;
 * resolves with its exit code (1 without printing a stack when its dependencies are missing).
 */
export function serveCloud(opts: ServeOptions): Promise<number> {
  const missing = missingCloudDeps();
  if (missing) {
    console.error(missing);
    return Promise.resolve(1);
  }
  const env = {
    ...process.env,
    OAK_MODE: ModeSchema.parse(opts.mode ?? 'local'),
    PORT: String(PortSchema.parse(opts.port ?? '4900')),
    OAK_DATA_DIR: opts.data ? resolve(opts.data) : defaultDataDir(),
    HOST: process.env.HOST ?? (opts.lan ? '0.0.0.0' : '127.0.0.1'),
  };
  if (opts.lan) for (const ip of lanAddresses()) console.log(`En la red: http://${ip}:${env.PORT}/`);
  const child = spawn(process.execPath, ['--import', 'tsx', join('src', 'main.ts')], { cwd: CLOUD_DIR, env, stdio: 'inherit' });
  const keepAlive = (): void => undefined;
  const stopChild = (): void => {
    child.kill();
  };
  process.on('SIGINT', keepAlive);
  process.once('SIGTERM', stopChild);
  process.once('exit', stopChild);
  return new Promise((ok, fail) => {
    child.once('error', fail);
    child.once('exit', (code) => {
      process.off('SIGINT', keepAlive);
      process.off('SIGTERM', stopChild);
      process.off('exit', stopChild);
      ok(code ?? 0);
    });
  });
}
