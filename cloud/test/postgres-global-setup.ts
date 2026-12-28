import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

const IMAGE = 'postgres:18.7-alpine';
let container: StartedPostgreSqlContainer | null = null;

export async function setup(): Promise<void> {
  if (process.env.OAK_TEST_DATABASE_URL) return;
  try {
    container = await new PostgreSqlContainer(IMAGE).start();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `No se pudo iniciar Postgres con Docker (${reason}). Abre Docker Desktop y vuelve a intentar, define OAK_TEST_DATABASE_URL con un Postgres propio, o usa: npm run test:no-docker`,
    );
  }
  process.env.OAK_TEST_DATABASE_URL = container.getConnectionUri();
}

export async function teardown(): Promise<void> {
  await container?.stop();
  container = null;
}
