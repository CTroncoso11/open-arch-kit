import { describe, expect, it } from 'vitest';
import { erDiagram } from '../er.js';
import { catalogToModel, type Catalog, type CatalogColumn, type CatalogTable } from './catalog.js';

const column = (name: string, extra: Partial<CatalogColumn> = {}): CatalogColumn => ({
  name,
  type: 'int',
  nullable: false,
  ...extra,
});

const table = (
  schema: string,
  name: string,
  columns: CatalogColumn[],
  extra: Partial<Omit<CatalogTable, 'schema' | 'name' | 'columns'>> = {},
): CatalogTable => ({
  schema,
  name,
  columns,
  uniques: [],
  foreignKeys: [],
  ...extra,
});

const catalogOf = (tables: CatalogTable[], defaultSchema = 'public'): Catalog => ({
  dialect: 'postgres',
  defaultSchema,
  tables,
});

describe('catalogToModel', () => {
  it('maps a many-to-one foreign key to a one-to-zero-many diagram relation', () => {
    const catalog = catalogOf([
      table('public', 'CLIENTE', [column('id', { type: 'uuid', pk: 1 }), column('nombre', { type: 'text' })]),
      table(
        'public',
        'PEDIDO',
        [
          column('id', { pk: 1 }),
          column('cliente_id', { type: 'uuid' }),
          column('notas', { type: 'text', nullable: true }),
        ],
        {
          foreignKeys: [
            { name: 'fk_pedido_cliente', columns: ['cliente_id'], refSchema: 'public', refTable: 'CLIENTE', refColumns: ['id'] },
          ],
        },
      ),
    ]);
    const model = catalogToModel(catalog);
    expect(model.source).toBe('database');
    expect(model.entities.map((entity) => entity.name)).toEqual(['CLIENTE', 'PEDIDO']);
    expect(model.relations).toEqual([
      {
        from: 'PEDIDO',
        to: 'CLIENTE',
        kind: 'many-to-one',
        columns: ['cliente_id'],
        refColumns: ['id'],
        optional: false,
      },
    ]);
    const diagram = erDiagram(model);
    expect(diagram.spec.entities.find((entity) => entity.id === 'PEDIDO')?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk' },
      { name: 'cliente_id', type: 'uuid', key: 'fk' },
      { name: 'notas', type: 'text', nullable: true },
    ]);
    expect(diagram.spec.relations).toEqual([
      {
        from: 'CLIENTE',
        to: 'PEDIDO',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['cliente_id'],
      },
    ]);
  });

  it('maps unique foreign keys and foreign keys equal to the primary key to one-to-one', () => {
    const uniqueCatalog = catalogOf([
      table('public', 'USER', [column('id', { pk: 1 })]),
      table(
        'public',
        'PROFILE',
        [column('id', { pk: 1 }), column('user_id')],
        {
          uniques: [{ name: 'uq_profile_user', columns: ['user_id'] }],
          foreignKeys: [{ columns: ['user_id'], refSchema: 'public', refTable: 'USER', refColumns: ['id'] }],
        },
      ),
    ]);
    const uniqueModel = catalogToModel(uniqueCatalog);
    expect(uniqueModel.relations[0]).toMatchObject({ from: 'PROFILE', to: 'USER', kind: 'one-to-one', optional: false });
    expect(uniqueModel.entities[1]?.columns.find((entry) => entry.name === 'user_id')?.unique).toBe(true);
    expect(erDiagram(uniqueModel).spec.relations).toEqual([
      {
        from: 'USER',
        to: 'PROFILE',
        fromCard: 'one',
        toCard: 'zero-one',
        fromColumns: ['id'],
        toColumns: ['user_id'],
      },
    ]);

    const pkCatalog = catalogOf([
      table('public', 'PEDIDO', [column('id', { pk: 1 })]),
      table(
        'public',
        'PAGO',
        [column('pedido_id', { pk: 1 }), column('referencia', { type: 'varchar(40)' })],
        {
          uniques: [{ name: 'uq_pago_ref', columns: ['referencia'] }],
          foreignKeys: [{ columns: ['pedido_id'], refSchema: 'public', refTable: 'PEDIDO', refColumns: ['id'] }],
        },
      ),
    ]);
    const pkModel = catalogToModel(pkCatalog);
    expect(pkModel.relations[0]).toMatchObject({ from: 'PAGO', to: 'PEDIDO', kind: 'one-to-one', optional: false });
    expect(erDiagram(pkModel).spec.relations).toEqual([
      {
        from: 'PEDIDO',
        to: 'PAGO',
        fromCard: 'one',
        toCard: 'zero-one',
        identifying: true,
        fromColumns: ['id'],
        toColumns: ['pedido_id'],
      },
    ]);
  });

  it('marks nullable foreign keys as optional on the zero-one side', () => {
    const catalog = catalogOf([
      table('public', 'CATEGORIA', [column('id', { pk: 1 })]),
      table(
        'public',
        'PRODUCTO',
        [column('id', { pk: 1 }), column('categoria_id', { nullable: true })],
        {
          foreignKeys: [{ columns: ['categoria_id'], refSchema: 'public', refTable: 'CATEGORIA', refColumns: ['id'] }],
        },
      ),
    ]);
    const model = catalogToModel(catalog);
    expect(model.relations).toEqual([
      {
        from: 'PRODUCTO',
        to: 'CATEGORIA',
        kind: 'many-to-one',
        columns: ['categoria_id'],
        refColumns: ['id'],
        optional: true,
      },
    ]);
    expect(erDiagram(model).spec.relations).toEqual([
      {
        from: 'CATEGORIA',
        to: 'PRODUCTO',
        fromCard: 'zero-one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['categoria_id'],
      },
    ]);
  });

  it('handles composite primary and foreign keys, including nullable and unique combinations', () => {
    const catalog = catalogOf([
      table('public', 'PADRE', [column('a', { pk: 1 }), column('b', { pk: 2 }), column('nombre')]),
      table(
        'public',
        'HIJO',
        [column('id', { pk: 1 }), column('pa'), column('pb', { nullable: true })],
        {
          foreignKeys: [{ columns: ['pa', 'pb'], refSchema: 'public', refTable: 'PADRE', refColumns: ['a', 'b'] }],
        },
      ),
      table(
        'public',
        'DETALLE',
        [column('pa', { pk: 1 }), column('pb', { pk: 2 }), column('valor')],
        {
          foreignKeys: [{ columns: ['pa', 'pb'], refSchema: 'public', refTable: 'PADRE', refColumns: ['a', 'b'] }],
        },
      ),
      table(
        'public',
        'UNICO_COMPUESTO',
        [column('id', { pk: 1 }), column('x'), column('y')],
        {
          uniques: [{ columns: ['x', 'y'] }],
          foreignKeys: [{ columns: ['x', 'y'], refSchema: 'public', refTable: 'PADRE', refColumns: ['a', 'b'] }],
        },
      ),
    ]);
    const model = catalogToModel(catalog);
    expect(model.relations).toEqual([
      {
        from: 'HIJO',
        to: 'PADRE',
        kind: 'many-to-one',
        columns: ['pa', 'pb'],
        refColumns: ['a', 'b'],
        optional: true,
      },
      {
        from: 'DETALLE',
        to: 'PADRE',
        kind: 'one-to-one',
        columns: ['pa', 'pb'],
        refColumns: ['a', 'b'],
        optional: false,
      },
      {
        from: 'UNICO_COMPUESTO',
        to: 'PADRE',
        kind: 'one-to-one',
        columns: ['x', 'y'],
        refColumns: ['a', 'b'],
        optional: false,
      },
    ]);
    const unico = model.entities.find((entity) => entity.name === 'UNICO_COMPUESTO');
    expect(unico?.columns.find((entry) => entry.name === 'x')?.unique).toBeUndefined();
    expect(unico?.columns.find((entry) => entry.name === 'y')?.unique).toBeUndefined();
    const diagram = erDiagram(model);
    const hijo = diagram.spec.entities.find((entity) => entity.id === 'HIJO');
    expect(hijo?.columns?.map((entry) => entry.key)).toEqual(['pk', 'fk', 'fk']);
    expect(diagram.spec.relations).toEqual([
      {
        from: 'PADRE',
        to: 'DETALLE',
        fromCard: 'one',
        toCard: 'zero-one',
        identifying: true,
        fromColumns: ['a', 'b'],
        toColumns: ['pa', 'pb'],
      },
      {
        from: 'PADRE',
        to: 'HIJO',
        fromCard: 'zero-one',
        toCard: 'zero-many',
        fromColumns: ['a', 'b'],
        toColumns: ['pa', 'pb'],
      },
      {
        from: 'PADRE',
        to: 'UNICO_COMPUESTO',
        fromCard: 'one',
        toCard: 'zero-one',
        fromColumns: ['a', 'b'],
        toColumns: ['x', 'y'],
      },
    ]);
  });

  it('keeps a foreign key to a unique non-primary column bound to that column', () => {
    const catalog = catalogOf([
      table('public', 'CLIENTE', [column('id', { pk: 1 }), column('email', { type: 'text' })], {
        uniques: [{ name: 'uq_cliente_email', columns: ['email'] }],
      }),
      table(
        'public',
        'PEDIDO',
        [column('id', { pk: 1 }), column('cliente_email', { type: 'text' })],
        {
          foreignKeys: [
            { columns: ['cliente_email'], refSchema: 'public', refTable: 'CLIENTE', refColumns: ['email'] },
          ],
        },
      ),
    ]);
    const model = catalogToModel(catalog);
    expect(model.relations).toEqual([
      {
        from: 'PEDIDO',
        to: 'CLIENTE',
        kind: 'many-to-one',
        columns: ['cliente_email'],
        refColumns: ['email'],
        optional: false,
      },
    ]);
    const diagram = erDiagram(model);
    expect(diagram.spec.entities.find((entity) => entity.id === 'CLIENTE')?.columns).toContainEqual({
      name: 'email',
      type: 'text',
      key: 'uk',
    });
    expect(diagram.spec.relations).toEqual([
      {
        from: 'CLIENTE',
        to: 'PEDIDO',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['email'],
        toColumns: ['cliente_email'],
      },
    ]);
  });

  it('folds a two-column primary-key join table into a many-to-many relation and warns', () => {
    const catalog = catalogOf([
      table('public', 'LIBRO', [column('id', { pk: 1 })]),
      table('public', 'ETIQUETA', [column('id', { pk: 1 })]),
      table(
        'public',
        'LIBRO_ETIQUETA',
        [column('libro_id', { pk: 1 }), column('etiqueta_id', { pk: 2 })],
        {
          foreignKeys: [
            { columns: ['libro_id'], refSchema: 'public', refTable: 'LIBRO', refColumns: ['id'] },
            { columns: ['etiqueta_id'], refSchema: 'public', refTable: 'ETIQUETA', refColumns: ['id'] },
          ],
        },
      ),
    ]);
    const model = catalogToModel(catalog);
    expect(model.entities.map((entity) => entity.name)).toEqual(['LIBRO', 'ETIQUETA']);
    expect(model.relations).toEqual([
      {
        from: 'LIBRO',
        to: 'ETIQUETA',
        kind: 'many-to-many',
        columns: ['libro_id', 'etiqueta_id'],
        optional: false,
      },
    ]);
    expect(catalog.warnings).toHaveLength(1);
    expect(catalog.warnings?.[0]).toContain('LIBRO_ETIQUETA');
    expect(catalog.warnings?.[0]).toContain('N:N');
    expect(erDiagram(model).spec.relations).toEqual([
      { from: 'ETIQUETA', to: 'LIBRO', fromCard: 'zero-many', toCard: 'zero-many' },
    ]);
  });

  it('keeps a join table that has extra columns as an entity with its two foreign keys', () => {
    const catalog = catalogOf([
      table('public', 'USUARIO', [column('id', { pk: 1 })]),
      table('public', 'GRUPO', [column('id', { pk: 1 })]),
      table(
        'public',
        'MIEMBRO',
        [column('usuario_id', { pk: 1 }), column('grupo_id', { pk: 2 }), column('desde', { type: 'timestamp' })],
        {
          foreignKeys: [
            { columns: ['usuario_id'], refSchema: 'public', refTable: 'USUARIO', refColumns: ['id'] },
            { columns: ['grupo_id'], refSchema: 'public', refTable: 'GRUPO', refColumns: ['id'] },
          ],
        },
      ),
    ]);
    const warnings: string[] = [];
    const model = catalogToModel(catalog, warnings);
    expect(model.entities.map((entity) => entity.name)).toEqual(['USUARIO', 'GRUPO', 'MIEMBRO']);
    expect(model.relations.map((relation) => `${relation.from}->${relation.to}:${relation.kind}`)).toEqual([
      'MIEMBRO->USUARIO:many-to-one',
      'MIEMBRO->GRUPO:many-to-one',
    ]);
    expect(warnings).toEqual([]);
  });

  it('supports self references', () => {
    const catalog = catalogOf([
      table('public', 'EMPLEADO', [column('id', { pk: 1 }), column('jefe_id', { nullable: true })], {
        foreignKeys: [{ columns: ['jefe_id'], refSchema: 'public', refTable: 'EMPLEADO', refColumns: ['id'] }],
      }),
    ]);
    const model = catalogToModel(catalog);
    expect(model.relations).toEqual([
      {
        from: 'EMPLEADO',
        to: 'EMPLEADO',
        kind: 'many-to-one',
        columns: ['jefe_id'],
        refColumns: ['id'],
        optional: true,
      },
    ]);
    expect(erDiagram(model).spec.relations).toEqual([
      {
        from: 'EMPLEADO',
        to: 'EMPLEADO',
        fromCard: 'zero-one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['jefe_id'],
      },
    ]);
  });

  it('qualifies entity names when several schemas are present and resolves references across schemas', () => {
    const catalog = catalogOf([
      table('public', 'usuarios', [column('id', { type: 'uuid', pk: 1 })]),
      table('ventas', 'pedidos', [column('id', { pk: 1 }), column('usuario_id', { type: 'uuid' })], {
        foreignKeys: [{ columns: ['usuario_id'], refSchema: 'public', refTable: 'usuarios', refColumns: ['id'] }],
      }),
      table('ventas', 'usuarios', [column('id', { type: 'uuid', pk: 1 })]),
    ]);
    const model = catalogToModel(catalog);
    expect(model.entities.map((entity) => entity.name)).toEqual([
      'public.usuarios',
      'ventas.pedidos',
      'ventas.usuarios',
    ]);
    expect(model.relations).toEqual([
      {
        from: 'ventas.pedidos',
        to: 'public.usuarios',
        kind: 'many-to-one',
        columns: ['usuario_id'],
        refColumns: ['id'],
        optional: false,
      },
    ]);
    const diagram = erDiagram(model);
    expect(diagram.spec.entities.map((entity) => entity.id)).toEqual([
      'public.usuarios',
      'ventas.pedidos',
      'ventas.usuarios',
    ]);
    expect(diagram.spec.relations).toEqual([
      {
        from: 'public.usuarios',
        to: 'ventas.pedidos',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['usuario_id'],
      },
    ]);
  });

  it('skips foreign keys whose referenced table is not in the catalog and warns', () => {
    const catalog = catalogOf([
      table('public', 'HIJO', [column('id', { pk: 1 }), column('padre_id')], {
        foreignKeys: [{ columns: ['padre_id'], refSchema: 'public', refTable: 'PADRE', refColumns: ['id'] }],
      }),
    ]);
    const warnings: string[] = [];
    const model = catalogToModel(catalog, warnings);
    expect(model.relations).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('HIJO');
    expect(warnings[0]).toContain('PADRE');
  });
});
