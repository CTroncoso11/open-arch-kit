import { createCloudApp } from './app.js';
import { optionsFromEnv } from './config.js';
import { errorMessage } from './http.js';

const opts = optionsFromEnv(process.env);
const app = await createCloudApp(opts).catch((err: unknown) => {
  console.error(`No arrancó el servidor: ${errorMessage(err)}`);
  process.exit(1);
});
const where = opts.databaseUrl ? 'Postgres (DATABASE_URL)' : `PGlite en ${opts.dataDir ?? 'memoria'}`;
console.log(`open-arch-kit ${opts.mode === 'local' ? 'local' : 'nube'} en ${app.url}  ·  datos: ${where}\nCtrl+C para salir.`);

const stop = (): void => {
  app.close().then(
    () => process.exit(0),
    (err: unknown) => {
      console.error(err);
      process.exit(1);
    },
  );
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
