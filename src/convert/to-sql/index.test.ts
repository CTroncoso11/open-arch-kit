import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { convertTo } from '../../convert-to.js';
import { readSqlModel } from '../../discover/parse/er-sql.js';
import { UnsupportedConversionError } from 'oak-format/engine/dsl/index.js';
import { DiagramSpecSchema, type ErSpec } from 'oak-format/engine/types.js';
import { SQL_DIALECTS, type SqlDialect } from './dialects.js';
import { toSql } from './index.js';

const er = (input: unknown): ErSpec => {
  const spec = DiagramSpecSchema.parse(input);
  if (spec.type !== 'er') throw new Error('expected er');
  return spec;
};

const SHOP = er({
  type: 'er',
  title: 'Tienda',
  entities: [
    {
      id: 'CLIENTE',
      columns: [
        { name: 'id', type: 'uuid', key: 'pk' },
        { name: 'nombre', type: 'text' },
        { name: 'activo', type: 'boolean' },
        { name: 'creado_en', type: 'timestamp' },
      ],
    },
    {
      id: 'PEDIDO',
      columns: [
        { name: 'id', type: 'serial', key: 'pk' },
        { name: 'cliente_id', type: 'uuid', key: 'fk' },
        { name: 'total', type: 'numeric(12,2)' },
        { name: 'notas', type: 'text', nullable: true },
      ],
    },
    {
      id: 'PAGO',
      columns: [
        { name: 'pedido_id', type: 'int', key: 'pk' },
        { name: 'referencia', type: 'varchar(40)', key: 'uk' },
        { name: 'datos', type: 'json' },
      ],
    },
  ],
  relations: [
    { from: 'CLIENTE', to: 'PEDIDO', fromCard: 'one', toCard: 'zero-many', label: 'hace' },
    { from: 'PEDIDO', to: 'PAGO', fromCard: 'one', toCard: 'zero-one', identifying: true, label: 'se cobra' },
  ],
});

const EXPECTED: Record<SqlDialect, string> = {
  postgres: `-- Generado por Oak · PostgreSQL · Tienda

CREATE TABLE "CLIENTE" (
  "id" UUID NOT NULL,
  "nombre" TEXT NOT NULL,
  "activo" BOOLEAN NOT NULL,
  "creado_en" TIMESTAMP NOT NULL,
  CONSTRAINT "pk_CLIENTE" PRIMARY KEY ("id")
);

CREATE TABLE "PEDIDO" (
  "id" SERIAL NOT NULL,
  "cliente_id" UUID NOT NULL,
  "total" numeric(12,2) NOT NULL,
  "notas" TEXT,
  CONSTRAINT "pk_PEDIDO" PRIMARY KEY ("id"),
  CONSTRAINT "fk_PEDIDO_CLIENTE" FOREIGN KEY ("cliente_id") REFERENCES "CLIENTE" ("id")
);

CREATE TABLE "PAGO" (
  "pedido_id" int NOT NULL,
  "referencia" varchar(40) NOT NULL,
  "datos" JSON NOT NULL,
  CONSTRAINT "pk_PAGO" PRIMARY KEY ("pedido_id"),
  CONSTRAINT "uq_PAGO_referencia" UNIQUE ("referencia"),
  CONSTRAINT "uq_PAGO_pedido_id" UNIQUE ("pedido_id"),
  CONSTRAINT "fk_PAGO_PEDIDO" FOREIGN KEY ("pedido_id") REFERENCES "PEDIDO" ("id")
);
`,
  mysql: `-- Generado por Oak · MySQL · Tienda

CREATE TABLE \`CLIENTE\` (
  \`id\` CHAR(36) NOT NULL,
  \`nombre\` TEXT NOT NULL,
  \`activo\` TINYINT(1) NOT NULL,
  \`creado_en\` DATETIME NOT NULL,
  CONSTRAINT \`pk_CLIENTE\` PRIMARY KEY (\`id\`)
);

CREATE TABLE \`PEDIDO\` (
  \`id\` INT AUTO_INCREMENT NOT NULL,
  \`cliente_id\` CHAR(36) NOT NULL,
  \`total\` numeric(12,2) NOT NULL,
  \`notas\` TEXT,
  CONSTRAINT \`pk_PEDIDO\` PRIMARY KEY (\`id\`),
  CONSTRAINT \`fk_PEDIDO_CLIENTE\` FOREIGN KEY (\`cliente_id\`) REFERENCES \`CLIENTE\` (\`id\`)
);

CREATE TABLE \`PAGO\` (
  \`pedido_id\` int NOT NULL,
  \`referencia\` varchar(40) NOT NULL,
  \`datos\` JSON NOT NULL,
  CONSTRAINT \`pk_PAGO\` PRIMARY KEY (\`pedido_id\`),
  CONSTRAINT \`uq_PAGO_referencia\` UNIQUE (\`referencia\`),
  CONSTRAINT \`uq_PAGO_pedido_id\` UNIQUE (\`pedido_id\`),
  CONSTRAINT \`fk_PAGO_PEDIDO\` FOREIGN KEY (\`pedido_id\`) REFERENCES \`PEDIDO\` (\`id\`)
);
`,
  mariadb: `-- Generado por Oak · MariaDB · Tienda

CREATE TABLE \`CLIENTE\` (
  \`id\` CHAR(36) NOT NULL,
  \`nombre\` TEXT NOT NULL,
  \`activo\` TINYINT(1) NOT NULL,
  \`creado_en\` DATETIME NOT NULL,
  CONSTRAINT \`pk_CLIENTE\` PRIMARY KEY (\`id\`)
);

CREATE TABLE \`PEDIDO\` (
  \`id\` INT AUTO_INCREMENT NOT NULL,
  \`cliente_id\` CHAR(36) NOT NULL,
  \`total\` numeric(12,2) NOT NULL,
  \`notas\` TEXT,
  CONSTRAINT \`pk_PEDIDO\` PRIMARY KEY (\`id\`),
  CONSTRAINT \`fk_PEDIDO_CLIENTE\` FOREIGN KEY (\`cliente_id\`) REFERENCES \`CLIENTE\` (\`id\`)
);

CREATE TABLE \`PAGO\` (
  \`pedido_id\` int NOT NULL,
  \`referencia\` varchar(40) NOT NULL,
  \`datos\` JSON NOT NULL,
  CONSTRAINT \`pk_PAGO\` PRIMARY KEY (\`pedido_id\`),
  CONSTRAINT \`uq_PAGO_referencia\` UNIQUE (\`referencia\`),
  CONSTRAINT \`uq_PAGO_pedido_id\` UNIQUE (\`pedido_id\`),
  CONSTRAINT \`fk_PAGO_PEDIDO\` FOREIGN KEY (\`pedido_id\`) REFERENCES \`PEDIDO\` (\`id\`)
);
`,
  sqlite: `-- Generado por Oak · SQLite · Tienda

PRAGMA foreign_keys = ON;

CREATE TABLE "CLIENTE" (
  "id" TEXT NOT NULL,
  "nombre" TEXT NOT NULL,
  "activo" INTEGER NOT NULL,
  "creado_en" TEXT NOT NULL,
  CONSTRAINT "pk_CLIENTE" PRIMARY KEY ("id")
);

CREATE TABLE "PEDIDO" (
  "id" INTEGER NOT NULL,
  "cliente_id" TEXT NOT NULL,
  "total" numeric(12,2) NOT NULL,
  "notas" TEXT,
  CONSTRAINT "pk_PEDIDO" PRIMARY KEY ("id"),
  CONSTRAINT "fk_PEDIDO_CLIENTE" FOREIGN KEY ("cliente_id") REFERENCES "CLIENTE" ("id")
);

CREATE TABLE "PAGO" (
  "pedido_id" int NOT NULL,
  "referencia" varchar(40) NOT NULL,
  "datos" TEXT NOT NULL,
  CONSTRAINT "pk_PAGO" PRIMARY KEY ("pedido_id"),
  CONSTRAINT "uq_PAGO_referencia" UNIQUE ("referencia"),
  CONSTRAINT "uq_PAGO_pedido_id" UNIQUE ("pedido_id"),
  CONSTRAINT "fk_PAGO_PEDIDO" FOREIGN KEY ("pedido_id") REFERENCES "PEDIDO" ("id")
);
`,
  sqlserver: `-- Generado por Oak · SQL Server · Tienda

CREATE TABLE [CLIENTE] (
  [id] UNIQUEIDENTIFIER NOT NULL,
  [nombre] NVARCHAR(MAX) NOT NULL,
  [activo] BIT NOT NULL,
  [creado_en] DATETIME2 NOT NULL,
  CONSTRAINT [pk_CLIENTE] PRIMARY KEY ([id])
);

CREATE TABLE [PEDIDO] (
  [id] INT IDENTITY(1,1) NOT NULL,
  [cliente_id] UNIQUEIDENTIFIER NOT NULL,
  [total] numeric(12,2) NOT NULL,
  [notas] NVARCHAR(MAX),
  CONSTRAINT [pk_PEDIDO] PRIMARY KEY ([id]),
  CONSTRAINT [fk_PEDIDO_CLIENTE] FOREIGN KEY ([cliente_id]) REFERENCES [CLIENTE] ([id])
);

CREATE TABLE [PAGO] (
  [pedido_id] int NOT NULL,
  [referencia] varchar(40) NOT NULL,
  [datos] NVARCHAR(MAX) NOT NULL,
  CONSTRAINT [pk_PAGO] PRIMARY KEY ([pedido_id]),
  CONSTRAINT [uq_PAGO_referencia] UNIQUE ([referencia]),
  CONSTRAINT [uq_PAGO_pedido_id] UNIQUE ([pedido_id]),
  CONSTRAINT [fk_PAGO_PEDIDO] FOREIGN KEY ([pedido_id]) REFERENCES [PEDIDO] ([id])
);
`,
};

describe('toSql exact output per dialect', () => {
  it.each(SQL_DIALECTS)('%s', (dialect) => {
    expect(toSql(SHOP, dialect)).toEqual({ text: EXPECTED[dialect], losses: [] });
  });
});

describe('toSql relations and ordering', () => {
  it('creates referenced tables first', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'ORDER', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'customer_id', type: 'int', key: 'fk' }] },
        { id: 'CUSTOMER', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
      ],
      relations: [{ from: 'CUSTOMER', to: 'ORDER', fromCard: 'one', toCard: 'zero-many' }],
    });
    const { text } = toSql(spec, 'postgres');
    expect(text.indexOf('CREATE TABLE "CUSTOMER"')).toBeLessThan(text.indexOf('CREATE TABLE "ORDER"'));
    expect(text).toContain('CONSTRAINT "fk_ORDER_CUSTOMER" FOREIGN KEY ("customer_id") REFERENCES "CUSTOMER" ("id")');
  });

  it('defers cycle FKs with ALTER TABLE after all tables', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'A', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'b_id', type: 'int', key: 'fk' }] },
        { id: 'B', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'a_id', type: 'int', key: 'fk' }] },
      ],
      relations: [],
    });
    const postgres = toSql(spec, 'postgres').text;
    expect(postgres.indexOf('CREATE TABLE "A"')).toBeLessThan(postgres.indexOf('ALTER TABLE'));
    expect(postgres.indexOf('CREATE TABLE "B"')).toBeLessThan(postgres.indexOf('ALTER TABLE'));
    expect(postgres).toContain('ALTER TABLE "B" ADD CONSTRAINT "fk_B_A" FOREIGN KEY ("a_id") REFERENCES "A" ("id");');
    expect(postgres).toContain('CONSTRAINT "fk_A_B" FOREIGN KEY ("b_id") REFERENCES "B" ("id")');
    const sqlite = toSql(spec, 'sqlite').text;
    expect(sqlite).not.toContain('ALTER TABLE');
    expect(sqlite).toContain('PRAGMA foreign_keys = ON;');
    expect(sqlite.match(/FOREIGN KEY/g)?.length).toBe(2);
  });

  it('creates a composite join table for N:N relations', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'BOOK', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        { id: 'TAG', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
      ],
      relations: [{ from: 'BOOK', to: 'TAG', fromCard: 'zero-many', toCard: 'many' }],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain('CREATE TABLE "BOOK_TAG"');
    expect(text).toContain('"BOOK_id" int NOT NULL');
    expect(text).toContain('"TAG_id" int NOT NULL');
    expect(text).toContain('CONSTRAINT "pk_BOOK_TAG" PRIMARY KEY ("BOOK_id", "TAG_id")');
    expect(text).toContain('CONSTRAINT "fk_BOOK_TAG_BOOK" FOREIGN KEY ("BOOK_id") REFERENCES "BOOK" ("id")');
    expect(text).toContain('CONSTRAINT "fk_BOOK_TAG_TAG" FOREIGN KEY ("TAG_id") REFERENCES "TAG" ("id")');
    expect(text.indexOf('CREATE TABLE "BOOK"')).toBeLessThan(text.indexOf('CREATE TABLE "BOOK_TAG"'));
    expect(text.indexOf('CREATE TABLE "TAG"')).toBeLessThan(text.indexOf('CREATE TABLE "BOOK_TAG"'));
  });

  it('adds the FK column when missing and reports it', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'TEAM', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] },
        { id: 'MEMBER', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'name', type: 'text' }] },
      ],
      relations: [{ from: 'TEAM', to: 'MEMBER', fromCard: 'one', toCard: 'zero-many' }],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(text).toContain('"TEAM_id" UUID NOT NULL');
    expect(text).toContain('CONSTRAINT "fk_MEMBER_TEAM" FOREIGN KEY ("TEAM_id") REFERENCES "TEAM" ("id")');
    expect(losses.join('\n')).toContain('TEAM_id');
  });

  it('only puts identifying relation FKs in the child PK when the diagram marks them pk', () => {
    const base = {
      type: 'er',
      entities: [
        { id: 'ORDER', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'LINE',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'order_id', type: 'int' },
          ],
        },
      ],
      relations: [{ from: 'ORDER', to: 'LINE', fromCard: 'one', toCard: 'many', identifying: true }],
    };
    const unmarked = toSql(er(base), 'postgres').text;
    expect(unmarked).toContain('CONSTRAINT "pk_LINE" PRIMARY KEY ("id")');
    expect(unmarked).toContain('CONSTRAINT "fk_LINE_ORDER" FOREIGN KEY ("order_id") REFERENCES "ORDER" ("id")');
    const marked = er({
      ...base,
      entities: [
        { id: 'ORDER', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'LINE',
          columns: [
            { name: 'order_id', type: 'int', key: 'pk' },
            { name: 'line_no', type: 'int', key: 'pk' },
          ],
        },
      ],
    });
    const markedSql = toSql(marked, 'postgres').text;
    expect(markedSql).toContain('CONSTRAINT "pk_LINE" PRIMARY KEY ("order_id", "line_no")');
    expect(markedSql).toContain('CONSTRAINT "fk_LINE_ORDER" FOREIGN KEY ("order_id") REFERENCES "ORDER" ("id")');
  });

  it('adds UNIQUE on 1:1 FKs', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'USER', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        { id: 'PROFILE', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'user_id', type: 'int', key: 'fk' }] },
      ],
      relations: [{ from: 'USER', to: 'PROFILE', fromCard: 'one', toCard: 'zero-one' }],
    });
    const { text } = toSql(spec, 'postgres');
    expect(text).toContain('CONSTRAINT "uq_PROFILE_user_id" UNIQUE ("user_id")');
  });
});

const q = (name: string, dialect: SqlDialect): string =>
  dialect === 'mysql' || dialect === 'mariadb' ? `\`${name}\`` : dialect === 'sqlserver' ? `[${name}]` : `"${name}"`;

describe('toSql explicit relation keys', () => {
  it('uses the stored columns exactly even when their names follow no convention', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'ENTIDAD', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] },
        {
          id: 'PEDIDO',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'cliente_id', type: 'uuid', key: 'fk' },
          ],
        },
      ],
      relations: [
        {
          from: 'ENTIDAD',
          to: 'PEDIDO',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['id'],
          toColumns: ['cliente_id'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain('CONSTRAINT "fk_PEDIDO_ENTIDAD" FOREIGN KEY ("cliente_id") REFERENCES "ENTIDAD" ("id")');
    expect(text.match(/FOREIGN KEY/g)).toHaveLength(1);
    expect(text).not.toContain('ENTIDAD_id');
  });

  it('writes a composite bound key in order', () => {
    const spec = er({
      type: 'er',
      entities: [
        {
          id: 'PEDIDO',
          columns: [
            { name: 'tenant_id', type: 'uuid', key: 'pk' },
            { name: 'id', type: 'int', key: 'pk' },
          ],
        },
        {
          id: 'LINEA',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'pedido_tenant_id', type: 'uuid' },
            { name: 'pedido_id', type: 'int' },
          ],
        },
      ],
      relations: [
        {
          from: 'PEDIDO',
          to: 'LINEA',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['tenant_id', 'id'],
          toColumns: ['pedido_tenant_id', 'pedido_id'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain(
      'CONSTRAINT "fk_LINEA_PEDIDO" FOREIGN KEY ("pedido_tenant_id", "pedido_id") REFERENCES "PEDIDO" ("tenant_id", "id")',
    );
  });

  it('references a unique column that is not the primary key', () => {
    const spec = er({
      type: 'er',
      entities: [
        {
          id: 'USUARIO',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'email', type: 'text', key: 'uk' },
          ],
        },
        {
          id: 'PERFIL',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'correo', type: 'text' },
          ],
        },
      ],
      relations: [
        {
          from: 'USUARIO',
          to: 'PERFIL',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['email'],
          toColumns: ['correo'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain('CONSTRAINT "fk_PERFIL_USUARIO" FOREIGN KEY ("correo") REFERENCES "USUARIO" ("email")');
    expect(text).toContain('CONSTRAINT "pk_USUARIO" PRIMARY KEY ("id")');
  });

  it('creates two foreign keys for two relations between the same tables', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'CLIENTE', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'PEDIDO',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'facturacion_id', type: 'int', key: 'fk' },
            { name: 'envio_id', type: 'int', key: 'fk' },
          ],
        },
      ],
      relations: [
        {
          from: 'CLIENTE',
          to: 'PEDIDO',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['id'],
          toColumns: ['facturacion_id'],
        },
        {
          from: 'CLIENTE',
          to: 'PEDIDO',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['id'],
          toColumns: ['envio_id'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain('CONSTRAINT "fk_PEDIDO_CLIENTE" FOREIGN KEY ("facturacion_id") REFERENCES "CLIENTE" ("id")');
    expect(text).toContain('CONSTRAINT "fk_PEDIDO_CLIENTE_2" FOREIGN KEY ("envio_id") REFERENCES "CLIENTE" ("id")');
    expect(text.match(/FOREIGN KEY/g)).toHaveLength(2);
  });

  it('reports a broken key and falls back to the unbound path', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'ALUMNO', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'MATRICULA',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'alumno_id', type: 'int', key: 'fk' },
          ],
        },
      ],
      relations: [
        {
          from: 'ALUMNO',
          to: 'MATRICULA',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['id'],
          toColumns: ['no_existe_id'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses.some((loss) => loss.includes('inexistentes') && loss.includes('no_existe_id'))).toBe(true);
    expect(text).toContain('CONSTRAINT "fk_MATRICULA_ALUMNO" FOREIGN KEY ("alumno_id") REFERENCES "ALUMNO" ("id")');
    expect(text).not.toContain('no_existe_id');
    expect(text.match(/FOREIGN KEY/g)).toHaveLength(1);
  });

  it('places the child on the from end when the cardinalities say so', () => {
    const spec = er({
      type: 'er',
      entities: [
        {
          id: 'PEDIDO',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'quien', type: 'int' },
          ],
        },
        { id: 'USUARIO', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
      ],
      relations: [
        {
          from: 'PEDIDO',
          to: 'USUARIO',
          fromCard: 'zero-many',
          toCard: 'one',
          fromColumns: ['quien'],
          toColumns: ['id'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain('CONSTRAINT "fk_PEDIDO_USUARIO" FOREIGN KEY ("quien") REFERENCES "USUARIO" ("id")');
    expect(text).not.toContain('USUARIO_id');
  });

  it('adds UNIQUE to a bound one-to-one key', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'USER', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'PROFILE',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'titular', type: 'int' },
          ],
        },
      ],
      relations: [
        {
          from: 'USER',
          to: 'PROFILE',
          fromCard: 'one',
          toCard: 'zero-one',
          fromColumns: ['id'],
          toColumns: ['titular'],
        },
      ],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(losses).toEqual([]);
    expect(text).toContain('CONSTRAINT "fk_PROFILE_USER" FOREIGN KEY ("titular") REFERENCES "USER" ("id")');
    expect(text).toContain('CONSTRAINT "uq_PROFILE_titular" UNIQUE ("titular")');
  });

  it.each(SQL_DIALECTS)('quotes dotted ids per part in %s with clean derived names', (dialect) => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'ventas.clientes', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'ventas.pedidos',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'cliente_id', type: 'int' },
          ],
        },
      ],
      relations: [
        {
          from: 'ventas.clientes',
          to: 'ventas.pedidos',
          fromCard: 'one',
          toCard: 'zero-one',
          fromColumns: ['id'],
          toColumns: ['cliente_id'],
        },
      ],
    });
    const { text, losses } = toSql(spec, dialect);
    const qualified = (schema: string, table: string): string => (dialect === 'sqlite' ? q(`${schema}_${table}`, dialect) : `${q(schema, dialect)}.${q(table, dialect)}`);
    expect(losses).toEqual(
      dialect === 'postgres'
        ? []
        : dialect === 'sqlite'
          ? ['clientes', 'pedidos'].map((table) => `SQLite no tiene esquemas: "ventas.${table}" quedó como "ventas_${table}".`)
          : ['Antes de ejecutar este SQL crea los esquemas que faltan: ventas.'],
    );
    expect(text.includes('CREATE SCHEMA IF NOT EXISTS "ventas";')).toBe(dialect === 'postgres');
    expect(text).toContain(`CREATE TABLE ${qualified('ventas', 'clientes')} (`);
    expect(text).toContain(`CREATE TABLE ${qualified('ventas', 'pedidos')} (`);
    expect(text).toContain(`CONSTRAINT ${q('pk_clientes', dialect)} PRIMARY KEY (${q('id', dialect)})`);
    expect(text).toContain(`CONSTRAINT ${q('pk_pedidos', dialect)} PRIMARY KEY (${q('id', dialect)})`);
    expect(text).toContain(
      `CONSTRAINT ${q('fk_pedidos_clientes', dialect)} FOREIGN KEY (${q('cliente_id', dialect)}) REFERENCES ${qualified('ventas', 'clientes')} (${q('id', dialect)})`,
    );
    expect(text).toContain(`CONSTRAINT ${q('uq_pedidos_cliente_id', dialect)} UNIQUE (${q('cliente_id', dialect)})`);
    expect(text).not.toContain(q('ventas.clientes', dialect));
  });

  it('matches and generates FK names from the part after the last dot', () => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'ventas.pedidos', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        {
          id: 'ventas.lineas',
          columns: [
            { name: 'id', type: 'int', key: 'pk' },
            { name: 'nota', type: 'text' },
          ],
        },
      ],
      relations: [{ from: 'ventas.pedidos', to: 'ventas.lineas', fromCard: 'one', toCard: 'zero-many' }],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(text).toContain('"pedidos_id" int NOT NULL');
    expect(text).toContain('CONSTRAINT "fk_lineas_pedidos" FOREIGN KEY ("pedidos_id") REFERENCES "ventas"."pedidos" ("id")');
    expect(losses.join('\n')).toContain('pedidos_id');
  });
});

describe('toSql types, names and refusals', () => {
  const typed = (type: string): ErSpec => er({ type: 'er', entities: [{ id: 'orders', columns: [{ name: 'id', type, key: 'pk' }] }] });

  it.each(SQL_DIALECTS.flatMap((dialect) =>
    [
      'int); DROP TABLE users; --',
      'int\n); DROP TABLE users; --',
      "enum('a\\'); DROP TABLE users; --')",
      "enum('a'); DROP TABLE users; --')",
      '`x); DROP TABLE users; --`',
      '"x); DROP TABLE users; --"',
      '[x); DROP TABLE users; --]',
      'int, extra int',
      'int /* hidden */',
      '$$x$$',
    ].map((type) => [dialect, type] as const),
  ))('in %s does not write the type %j, and says so', (dialect, type) => {
    const { text, losses } = toSql(typed(type), dialect);
    expect(text).not.toMatch(/DROP|hidden|extra|\$\$/);
    expect(losses.some((loss) => loss.includes('no es válido'))).toBe(true);
  });

  it.each([
    'double precision',
    'numeric(5,-2)',
    'timestamp(6) without time zone',
    'numeric(10,2)[]',
    'text[][]',
    'public.order_status',
    '"Order Status"',
    'sales."Order Status"[]',
    '[dbo].[Money]',
  ])('writes the type %j as it is', (type) => {
    const { text, losses } = toSql(typed(type), 'postgres');
    expect(text).toContain(`"id" ${type} NOT NULL`);
    expect(losses).toEqual([]);
  });

  it.each([
    'int unsigned',
    'decimal(10, 2) unsigned zerofill',
    'nvarchar(max)',
    "enum('new','it''s paid; done')",
    'geometry(Point, 4326)',
    'varchar(80) character set utf8mb4',
    'citext',
    'año',
  ])('writes the type %j as it is, and says that the engine does not bring it', (type) => {
    const { text, losses } = toSql(typed(type), 'postgres');
    expect(text).toContain(`"id" ${type} NOT NULL`);
    expect(losses).toEqual([expect.stringContaining('no es un tipo que traiga PostgreSQL')]);
  });

  it.each([
    ['postgres', ['TEXT', 'VARCHAR(40)', 'NUMERIC', 'varchar', 'TIMESTAMP', 'timestamp with time zone']],
    ['mysql', ['VARCHAR(255)', 'VARCHAR(40)', 'DECIMAL(38,10)', 'VARCHAR(255)', 'DATETIME', 'DATETIME']],
    ['mariadb', ['VARCHAR(255)', 'VARCHAR(40)', 'DECIMAL(38,10)', 'VARCHAR(255)', 'DATETIME', 'DATETIME']],
    ['sqlite', ['TEXT', 'VARCHAR(40)', 'NUMERIC', 'varchar', 'TEXT', 'timestamp with time zone']],
    ['sqlserver', ['NVARCHAR(255)', 'NVARCHAR(40)', 'DECIMAL(38,10)', 'VARCHAR(255)', 'DATETIME2', 'DATETIMEOFFSET']],
  ] as const)('writes the words that diagrams use for types as types of %s', (dialect, expected) => {
    const types = ['string', 'string(40)', 'number', 'varchar', 'datetime', 'timestamp with time zone'];
    const { text, losses } = toSql(er({ type: 'er', entities: [{ id: 'T', columns: types.map((type, i) => ({ name: `c${i}`, type })) }] }), dialect);
    expected.forEach((type, i) => expect(text).toContain(`${q(`c${i}`, dialect)} ${type} NOT NULL`));
    expect(losses).toEqual([]);
  });

  it('answers at once to a very long type that is not valid', () => {
    for (const type of [`${'a '.repeat(20_000)}!`, `a(${"'',".repeat(20_000)}!`, `a(${'b '.repeat(20_000)}!`]) {
      const start = performance.now();
      toSql(typed(type), 'postgres');
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });

  it.each([
    ['postgres', 'TEXT'],
    ['mysql', 'VARCHAR(255)'],
    ['mariadb', 'VARCHAR(255)'],
    ['sqlite', 'TEXT'],
    ['sqlserver', 'NVARCHAR(255)'],
  ] as const)('uses the default type and a loss note for missing types in %s', (dialect, type) => {
    const spec = er({
      type: 'er',
      entities: [{ id: 'THING', columns: [{ name: 'id', key: 'pk' }, { name: 'data' }] }],
    });
    const { text, losses } = toSql(spec, dialect);
    expect(text).toContain(`${q('id', dialect)} ${type} NOT NULL`);
    expect(text).toContain(`${q('data', dialect)} ${type} NOT NULL`);
    expect(losses.filter((loss) => /sin tipo/.test(loss))).toHaveLength(2);
  });

  it('keeps spaces and reserved words quoted per dialect', () => {
    const spec = er({
      type: 'er',
      title: 'Reservados',
      entities: [
        {
          id: 'ORDER',
          columns: [
            { name: 'select', type: 'citext', key: 'pk' },
            { name: 'order date', type: 'timestamp' },
          ],
        },
      ],
    });
    const postgres = toSql(spec, 'postgres').text;
    expect(postgres).toContain('CREATE TABLE "ORDER"');
    expect(postgres).toContain('"select" citext NOT NULL');
    expect(postgres).toContain('"order date" TIMESTAMP NOT NULL');
    expect(toSql(spec, 'mysql').text).toContain('CREATE TABLE `ORDER`');
    expect(toSql(spec, 'mysql').text).toContain('`select` citext NOT NULL');
    expect(toSql(spec, 'sqlserver').text).toContain('CREATE TABLE [ORDER]');
    expect(toSql(spec, 'sqlserver').text).toContain('[order date] DATETIME2 NOT NULL');
  });

  it('slugifies only empty or invalid names and reports it', () => {
    const spec: ErSpec = {
      type: 'er',
      iconColor: 'theme',
      legend: false,
      entities: [{ id: '', columns: [{ name: 'col\u0001', type: 'text' }] }],
      relations: [],
    };
    const { text, losses } = toSql(spec, 'postgres');
    expect(text).toContain('CREATE TABLE "tabla"');
    expect(text).toContain('"col" TEXT NOT NULL');
    expect(losses).toEqual(expect.arrayContaining([expect.stringContaining('tabla'), expect.stringContaining('col')]));
  });

  it('truncates constraint names to 63 characters in postgres', () => {
    const longTable = 'T'.repeat(40);
    const longRef = 'R'.repeat(40);
    const spec: ErSpec = {
      type: 'er',
      iconColor: 'theme',
      legend: false,
      entities: [
        { id: longRef, columns: [{ name: 'id', type: 'int', key: 'pk' }] },
        { id: longTable, columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: `${longRef}_id`, type: 'int', key: 'fk' }] },
      ],
      relations: [],
    };
    const { text } = toSql(spec, 'postgres');
    const names = [...text.matchAll(/CONSTRAINT "([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name.length).toBeLessThanOrEqual(63);
    expect(text).toContain(`CONSTRAINT "${`fk_${longTable}_${longRef}`.slice(0, 63)}"`);
  });

  it('refuses non-ER diagrams through convertTo and toSql', () => {
    const flow = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
    expect(() => convertTo(flow, 'sql')).toThrow(UnsupportedConversionError);
    expect(() => convertTo(flow, 'sql')).toThrow('Solo los diagramas entidad-relación (er) se pueden convertir a SQL.');
    expect(() => convertTo({ type: 'pages', pages: [] }, 'sql')).toThrow('Solo los diagramas entidad-relación (er) se pueden convertir a SQL.');
    // @ts-expect-error toSql rechaza en tiempo de ejecución un documento que no es ER.
    expect(() => toSql(flow, 'postgres')).toThrow(UnsupportedConversionError);
    // @ts-expect-error toSql rechaza en tiempo de ejecución un documento que no es ER.
    expect(() => toSql(flow, 'postgres')).toThrow('Solo los diagramas entidad-relación (er) se pueden convertir a SQL.');
  });

  it('passes the dialect option through convertTo', () => {
    const en = convertTo(SHOP, 'sql', (work) => work(SHOP), { dialect: 'mysql' });
    expect(en.text).toBe(EXPECTED.mysql);
  });
});

describe('toSql roundtrip through readSqlModel', () => {
  const view = (model: NonNullable<Awaited<ReturnType<typeof readSqlModel>>>) => ({
    entities: model.entities.map((entity) => ({
      name: entity.name,
      columns: entity.columns.map((column) => ({
        name: column.name,
        pk: column.pk === true,
        unique: column.unique === true,
        nullable: column.nullable === true,
      })),
    })),
    relations: model.relations
      .map((relation) => ({ from: relation.from, to: relation.to, kind: relation.kind, columns: relation.columns, optional: relation.optional }))
      .sort((a, b) => `${a.from}>${a.to}>${a.columns.join(',')}`.localeCompare(`${b.from}>${b.to}>${b.columns.join(',')}`)),
  });

  it.each(['postgres', 'mysql', 'sqlite'] as const)('%s reads back the same tables, columns and relations', async (dialect) => {
    const model = await readSqlModel([{ path: 'schema.sql', content: toSql(SHOP, dialect).text }]);
    expect(model).toBeDefined();
    if (!model) return;
    expect(view(model)).toEqual({
      entities: [
        {
          name: 'CLIENTE',
          columns: [
            { name: 'id', pk: true, unique: false, nullable: false },
            { name: 'nombre', pk: false, unique: false, nullable: false },
            { name: 'activo', pk: false, unique: false, nullable: false },
            { name: 'creado_en', pk: false, unique: false, nullable: false },
          ],
        },
        {
          name: 'PEDIDO',
          columns: [
            { name: 'id', pk: true, unique: false, nullable: false },
            { name: 'cliente_id', pk: false, unique: false, nullable: false },
            { name: 'total', pk: false, unique: false, nullable: false },
            { name: 'notas', pk: false, unique: false, nullable: true },
          ],
        },
        {
          name: 'PAGO',
          columns: [
            { name: 'pedido_id', pk: true, unique: true, nullable: false },
            { name: 'referencia', pk: false, unique: true, nullable: false },
            { name: 'datos', pk: false, unique: false, nullable: false },
          ],
        },
      ],
      relations: [
        { from: 'PAGO', to: 'PEDIDO', kind: 'one-to-one', columns: ['pedido_id'], optional: false },
        { from: 'PEDIDO', to: 'CLIENTE', kind: 'many-to-one', columns: ['cliente_id'], optional: false },
      ],
    });
  });
});

const sqliteBinary = ['better-sqlite3', 'sqlite3'].find((name) => existsSync(join(process.cwd(), 'node_modules', name)));

interface BetterSqliteModule {
  default: new (filename: string) => { exec(sql: string): unknown; close(): void };
}

interface Sqlite3Module {
  Database: new (filename: string) => { exec(sql: string, done: (err: Error | null) => void): void; close(done: () => void): void };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isBetterSqlite = (value: unknown): value is BetterSqliteModule =>
  isRecord(value) && typeof value.default === 'function';

const isSqlite3 = (value: unknown): value is Sqlite3Module => isRecord(value) && typeof value.Database === 'function';

describe.skipIf(sqliteBinary === undefined)('toSql SQLite execution', () => {
  it('executes the generated schema in an in-memory database', async () => {
    if (sqliteBinary === 'better-sqlite3') {
      const loaded: unknown = await import(sqliteBinary);
      if (!isBetterSqlite(loaded)) throw new Error('better-sqlite3 no exporta su constructor.');
      const db = new loaded.default(':memory:');
      try {
        db.exec(toSql(SHOP, 'sqlite').text);
      } finally {
        db.close();
      }
      return;
    }
    const loaded: unknown = await import(sqliteBinary ?? '');
    if (!isSqlite3(loaded)) throw new Error('sqlite3 no exporta Database.');
    await new Promise<void>((resolve, reject) => {
      const db = new loaded.Database(':memory:');
      db.exec(toSql(SHOP, 'sqlite').text, (err) => {
        db.close(() => (err ? reject(err) : resolve()));
      });
    });
  });
});

describe('toSql that the engine accepts', () => {
  const run = (text: string): DatabaseSync => {
    const db = new DatabaseSync(':memory:');
    db.exec(text);
    return db;
  };
  const employees = (nullable?: boolean): ErSpec =>
    er({
      type: 'er',
      entities: [{ id: 'emp', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'manager_id', type: 'int', ...(nullable !== undefined && { nullable }) }] }],
      relations: [{ from: 'emp', to: 'emp', fromCard: 'zero-one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['manager_id'] }],
    });

  it('lets a child go without a parent that is optional, unless its column says no', () => {
    const db = run(toSql(employees(), 'sqlite').text);
    db.exec('INSERT INTO emp (id) VALUES (1)');
    db.close();
    expect(toSql(employees(false), 'sqlite').text).toContain('"manager_id" int NOT NULL');
  });

  it.each([['zero-one', false], ['one', true]] as const)('writes the key it adds for a parent that is %s', (fromCard, isNotNull) => {
    const spec = er({
      type: 'er',
      entities: ['a', 'b'].map((id) => ({ id, columns: [{ name: 'id', type: 'int', key: 'pk' }] })),
      relations: [{ from: 'a', to: 'b', fromCard, toCard: 'zero-many' }],
    });
    expect(/"a_id" int NOT NULL/.test(toSql(spec, 'postgres').text)).toBe(isNotNull);
  });

  it('puts the tables of a schema in SQLite without repeating a name', () => {
    const table = (id: string) => ({ id, columns: [{ name: 'id', type: 'int', key: 'pk' as const }] });
    const spec = er({
      type: 'er',
      entities: [table('sales.orders'), table('sales_orders'), table('main.items')],
      relations: [{ from: 'sales.orders', to: 'main.items', fromCard: 'one', toCard: 'zero-many' }],
    });
    const db = run(toSql(spec, 'sqlite').text);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name)).toEqual(['items', 'sales_orders', 'sales_orders_2']);
    db.close();
  });

  it.each([['mysql', 64], ['mariadb', 64], ['sqlserver', 128]] as const)('cuts the names of constraints in %s at %i letters', (dialect, max) => {
    const column = { name: 'c'.repeat(60), type: 'int' };
    const spec = er({ type: 'er', entities: [{ id: 't'.repeat(60), columns: [{ ...column, key: 'pk' }, { ...column, name: 'd'.repeat(60), key: 'uk' }, { ...column, name: `${'d'.repeat(59)}e`, key: 'uk' }] }] });
    const names = [...toSql(spec, dialect).text.matchAll(/CONSTRAINT [`[]([^`\]]+)/g)].map((found) => found[1] ?? '');
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
    for (const name of names) expect(name.length).toBeLessThanOrEqual(max);
  });

  it.each([['mysql', 'VARCHAR(255)', 'TEXT'], ['sqlserver', 'NVARCHAR(255)', 'NVARCHAR(MAX)']] as const)('gives a length to a text of a key in %s, on both of its ends', (dialect, bounded, free) => {
    const spec = er({
      type: 'er',
      entities: [
        { id: 'a', columns: [{ name: 'code', type: 'text', key: 'pk' }, { name: 'note', type: 'text' }] },
        { id: 'b', columns: [{ name: 'a_code', type: 'text', key: 'fk' }] },
      ],
    });
    const { text, losses } = toSql(spec, dialect);
    for (const [name, type] of [['code', bounded], ['a_code', bounded], ['note', free]] as const) expect(text).toContain(`${q(name, dialect)} ${type} NOT NULL`);
    expect(losses.filter((loss) => loss.includes('clave'))).toHaveLength(2);
  });

  it('makes unique the columns that a foreign key points to', () => {
    const spec = er({
      type: 'er',
      entities: [{ id: 'users', columns: [{ name: 'id', type: 'int' }] }, { id: 'orders', columns: [{ name: 'user_id', type: 'int' }] }],
      relations: [{ from: 'users', to: 'orders', fromCard: 'one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['user_id'] }],
    });
    const { text, losses } = toSql(spec, 'postgres');
    expect(text).toContain('CONSTRAINT "uq_users_id" UNIQUE ("id")');
    expect(losses).toEqual([expect.stringContaining('users (id)')]);
  });

  it('tells the new name of each table of SQLite, also for the schema of its own', () => {
    const table = (id: string) => ({ id, columns: [{ name: 'id', type: 'int', key: 'pk' as const }] });
    const { text, losses } = toSql(er({ type: 'er', entities: [table('x.y'), table('x_y'), table('main.x_y'), table('main.free')] }), 'sqlite');
    expect([...text.matchAll(/CREATE TABLE "(\w+)"/g)].map((found) => found[1])).toEqual(['x_y_2', 'x_y', 'x_y_3', 'free']);
    expect(losses).toEqual([expect.stringMatching(/"x\.y".*"x_y_2"/), expect.stringMatching(/"main\.x_y".*"x_y_3"/)]);
  });

  it.each([
    ['postgres', '"sales"."users"', '"sales"."users_2"', 'CREATE SCHEMA IF NOT EXISTS "sales";'],
    ['mysql', '`sales`.`users`', '`sales`.`users_2`', undefined],
    ['mariadb', '`sales`.`users`', '`sales`.`users_2`', undefined],
    ['sqlserver', '[db].[sales].[users]', '[old].[sales].[users]', undefined],
  ] as const)('writes names of three parts as %s takes them', (dialect, first, second, schema) => {
    const table = (id: string) => ({ id, columns: [{ name: 'id', type: 'int', key: 'pk' as const }] });
    const { text, losses } = toSql(er({ type: 'er', entities: [table('db.sales.users'), table('old.sales.users')], relations: [] }), dialect);
    expect([...text.matchAll(/CREATE TABLE (\S+)/g)].map((found) => found[1])).toEqual([first, second]);
    expect(text.match(/CREATE SCHEMA .*/g) ?? []).toEqual(schema === undefined ? [] : [schema]);
    expect(losses.filter((loss) => loss.includes('"db.sales.users"'))).toHaveLength(dialect === 'sqlserver' ? 0 : 1);
  });
});

describe('a large diagram', () => {
  const id = { name: 'id', type: 'int', key: 'pk' as const };
  const quickly = (input: unknown): { text: string; losses: string[] } => {
    const spec = er(input);
    const start = performance.now();
    const done = toSql(spec, 'postgres');
    expect(performance.now() - start).toBeLessThan(700);
    return done;
  };

  it('is written in the time of its size, whatever its keys and names', () => {
    const chain = Array.from({ length: 5000 }, (_, i) => ({ id: `t${i}`, columns: [id, ...(i < 4999 ? [{ name: `t${i + 1}_id`, type: 'int', key: 'fk' }] : [])] }));
    const { text, losses } = quickly({ type: 'er', entities: chain });
    expect(losses).toEqual([]);
    // Each table goes after the one it points to, and no key has to wait for the end.
    expect([...text.matchAll(/CREATE TABLE "t(\d+)"/g)].map((found) => Number(found[1]))).toEqual(chain.map((_, i) => 4999 - i));
    expect(text).not.toContain('ALTER TABLE');
    expect(quickly({ type: 'er', entities: [{ id: 'a', columns: Array.from({ length: 10_000 }, () => ({ name: 'x', type: 'int' })) }] }).text).toContain('"x_10000"');
    expect(quickly({ type: 'er', entities: [{ id: 'a', columns: Array.from({ length: 5000 }, (_, i) => ({ name: `x${i}`, type: 'int', key: 'uk' })) }] }).text.match(/ UNIQUE /g)).toHaveLength(5000);
  });

  it('says how many notes did not fit', () => {
    const { losses } = quickly({ type: 'er', entities: [{ id: 'a', columns: Array.from({ length: 600 }, (_, i) => ({ name: `x${i}` })) }] });
    expect(losses).toHaveLength(501);
    expect(losses.at(-1)).toContain('100');
  });
});

it('guesses the table of a key by its name, and the first one wins', () => {
  const id = { name: 'id', type: 'int', key: 'pk' as const };
  const target = (column: string, tables: string[]): string | undefined => {
    const { text } = toSql(er({ type: 'er', entities: [{ id: 'child', columns: [{ name: 'code', type: 'int', key: 'pk' }, { name: column, type: 'int', key: 'fk' }] }, ...tables.map((name) => ({ id: name, columns: [id] }))] }), 'postgres');
    return /REFERENCES (\S+)/.exec(text)?.[1];
  };
  expect(target('user_id', ['other', 'a.user', 'b.user'])).toBe('"a"."user"');
  expect(target('id', ['first', 'second'])).toBe('"first"');
  expect(target('second', ['first', 'second'])).toBe('"second"');
  // Its own key has the same name as the column, so the next table with it is the one.
  expect(target('Code', ['first'])).toBeUndefined();
});
