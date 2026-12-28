import { z } from 'zod';

export const SQL_DIALECTS = ['postgres', 'mysql', 'mariadb', 'sqlite', 'sqlserver'] as const;
export type SqlDialect = (typeof SQL_DIALECTS)[number];
export const SqlDialectSchema = z.enum(SQL_DIALECTS);
export const DEFAULT_SQL_DIALECT: SqlDialect = 'postgres';

export const SQL_DIALECT_LABELS: Readonly<Record<SqlDialect, string>> = {
  postgres: 'PostgreSQL',
  mysql: 'MySQL',
  mariadb: 'MariaDB',
  sqlite: 'SQLite',
  sqlserver: 'SQL Server',
};
