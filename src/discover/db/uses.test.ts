import { describe, expect, it } from 'vitest';
import { expectBestTime } from 'oak-format/engine/test-utils/best-time.js';
import { usesInSql, type KnownObject, type UsesOptions } from './uses.js';

const KNOWN: KnownObject[] = [
  { schema: 'app', name: 'orders', kind: 'table' },
  { schema: 'app', name: 'customers', kind: 'table' },
  { schema: 'app', name: 'order items', kind: 'table' },
  { schema: 'audit', name: 'orders', kind: 'table' },
  { schema: 'app', name: 'refresh_totals', kind: 'routine' },
];

const uses = (sql: string, options: Partial<UsesOptions> = {}): string[] =>
  usesInSql(sql, KNOWN, { defaultSchema: 'app', ...options }).map((u) => `${u.access} ${u.schema}.${u.name}`);

describe('usesInSql', () => {
  it('tells reads from writes', () => {
    expect(uses('INSERT INTO orders SELECT * FROM customers')).toEqual(['write app.orders', 'read app.customers']);
    expect(uses('UPDATE orders SET total = 0')).toEqual(['write app.orders']);
    expect(uses('DELETE FROM orders WHERE id = 1')).toEqual(['write app.orders']);
    expect(uses('TRUNCATE TABLE orders')).toEqual(['write app.orders']);
    expect(uses('MERGE INTO orders USING customers ON 1 = 1')).toEqual(['write app.orders', 'read app.customers']);
  });

  it('keeps both when a table is read and written', () => {
    expect(uses('UPDATE orders SET total = 0; SELECT 1 FROM orders')).toEqual(['write app.orders', 'read app.orders']);
  });

  it('follows the comma list of an old style join, and stops at its end', () => {
    expect(uses('SELECT 1 FROM orders o, customers c WHERE o.id = c.id')).toEqual(['read app.orders', 'read app.customers']);
    expect(uses('SELECT orders, customers FROM audit.orders')).toEqual(['read audit.orders']);
  });

  it('tells tables with the same name in two schemas apart', () => {
    expect(uses('SELECT 1 FROM audit.orders JOIN orders ON true')).toEqual(['read audit.orders', 'read app.orders']);
    expect(uses('SELECT 1 FROM elsewhere.orders')).toEqual([]);
  });

  it('reads names quoted in every way, with spaces and several parts', () => {
    expect(uses('SELECT 1 FROM "app"."order items"')).toEqual(['read app.order items']);
    expect(uses('SELECT 1 FROM `app`.`order items`')).toEqual(['read app.order items']);
    expect(uses('SELECT 1 FROM [shop].[app].[order items]')).toEqual(['read app.order items']);
  });

  it('ignores names in comments and strings, also nested and with escaped quotes', () => {
    expect(uses("-- FROM orders\nSELECT 'it''s FROM orders' FROM customers")).toEqual(['read app.customers']);
    expect(uses('/* a /* FROM orders */ FROM orders */ SELECT 1 FROM customers')).toEqual(['read app.customers']);
    expect(uses("SELECT 'a\\' FROM orders' FROM customers # FROM orders", { mysql: true })).toEqual(['read app.customers']);
  });

  it('does not take a column, an alias or a longer name for a table', () => {
    expect(uses('SELECT c.orders FROM customers c')).toEqual(['read app.customers']);
    expect(uses('SELECT 1 FROM orders_archive')).toEqual([]);
  });

  it('finds the routines it calls', () => {
    expect(uses('CALL refresh_totals()')).toEqual(['call app.refresh_totals']);
    expect(uses('EXEC app.refresh_totals @id = 1')).toEqual(['call app.refresh_totals']);
    expect(uses('SELECT refresh_totals(1)')).toEqual(['call app.refresh_totals']);
    expect(uses('SELECT refresh_totals FROM customers')).toEqual(['read app.customers']);
  });

  it('respects upper case only in quoted names of engines that tell them apart', () => {
    const known: KnownObject[] = [
      { schema: 'app', name: 'Orders', kind: 'table' },
      { schema: 'app', name: 'orders', kind: 'table' },
    ];
    const read = (sql: string): string[] => usesInSql(sql, known, { defaultSchema: 'app', caseSensitive: true }).map((u) => u.name);
    expect(read('SELECT 1 FROM "Orders"')).toEqual(['Orders']);
    expect(read('SELECT 1 FROM ORDERS')).toEqual(['orders']);
  });

  it('survives text that never closes', () => {
    expect(uses("SELECT 'open FROM orders")).toEqual([]);
    expect(uses('SELECT 1 FROM customers /* open')).toEqual(['read app.customers']);
    expect(uses('SELECT 1 FROM "orders')).toEqual(['read app.orders']);
    expect(uses('')).toEqual([]);
  });


  it('does not take a common table expression for the table it hides', () => {
    expect(uses('WITH orders AS (SELECT * FROM customers) SELECT * FROM orders')).toEqual(['read app.customers']);
    expect(uses('WITH customers (id) AS NOT MATERIALIZED (SELECT 1), x AS (SELECT * FROM customers) SELECT * FROM x')).toEqual([]);
    expect(uses('WITH orders AS (SELECT * FROM orders) SELECT * FROM orders')).toEqual(['read app.orders']);
    expect(uses('WITH RECURSIVE orders AS (SELECT 1 UNION SELECT * FROM orders) SELECT * FROM orders')).toEqual([]);
    expect(uses('WITH orders AS (SELECT 1) SELECT * FROM orders; SELECT * FROM orders')).toEqual(['read app.orders']);
    expect(uses('SELECT * FROM (WITH orders AS (SELECT 1) SELECT * FROM orders) x, orders')).toEqual(['read app.orders']);
    expect(uses('WITH orders AS (SELECT 1) SELECT * FROM audit.orders')).toEqual(['read audit.orders']);
  });

  it('writes the table an UPDATE or DELETE names through its alias', () => {
    expect(uses('UPDATE o SET total = 1 FROM orders o JOIN customers c ON c.id = o.id')).toEqual(['write app.orders', 'read app.customers']);
    expect(uses('DELETE o FROM orders AS o INNER JOIN customers c ON c.id = o.id')).toEqual(['write app.orders', 'read app.customers']);
    expect(uses('DELETE orders FROM orders JOIN customers ON 1 = 1')).toEqual(['write app.orders', 'read app.customers']);
    expect(uses('DELETE o, c FROM orders o JOIN customers c ON 1 = 1', { mysql: true })).toEqual(['write app.orders', 'write app.customers']);
    expect(uses('UPDATE orders SET total = c.total FROM customers c WHERE c.id = orders.id')).toEqual(['write app.orders', 'read app.customers']);
    expect(uses('DELETE FROM orders WHERE id IN (SELECT id FROM orders)')).toEqual(['write app.orders', 'read app.orders']);
    expect(uses('DELETE orders WHERE id = 1')).toEqual(['write app.orders']);
    expect(uses('UPDATE TOP (5) orders SET total = 0')).toEqual(['write app.orders']);
  });

  it('knows every way to insert', () => {
    expect(uses('INSERT orders (id) VALUES (1)')).toEqual(['write app.orders']);
    expect(uses('REPLACE INTO orders VALUES (1)', { mysql: true })).toEqual(['write app.orders']);
    expect(uses('INSERT OR IGNORE INTO orders VALUES (1)')).toEqual(['write app.orders']);
    expect(uses('INSERT INTO audit.orders (orders, customers) VALUES (1, 2) ON DUPLICATE KEY UPDATE customers = 1', { mysql: true })).toEqual([
      'write audit.orders',
    ]);
    expect(uses('SELECT 1 FROM audit.orders; INSERT INTO audit.orders (id, customers) VALUES (1, 2)')).toEqual(['read audit.orders', 'write audit.orders']);
    expect(uses('TRUNCATE orders, customers')).toEqual(['write app.orders', 'write app.customers']);
  });

  it('does not read what only looks like a FROM', () => {
    expect(uses('SELECT EXTRACT(year FROM orders), SUBSTRING(x FROM customers), TRIM(BOTH FROM orders)')).toEqual([]);
    expect(uses('SELECT EXTRACT(year FROM (SELECT d FROM orders)) FROM customers')).toEqual(['read app.orders', 'read app.customers']);
    expect(uses('SELECT 1 FROM customers WHERE a IS NOT DISTINCT FROM orders')).toEqual(['read app.customers']);
    expect(uses('FETCH NEXT FROM orders INTO customers')).toEqual([]);
    expect(uses('SELECT 1 FROM audit.orders JOIN audit.orders b USING (customers)')).toEqual(['read audit.orders']);
  });

  it('tells a variable from a table after SELECT INTO', () => {
    expect(uses('SELECT total INTO @orders FROM customers')).toEqual(['read app.customers']);
    expect(uses('SELECT total INTO orders FROM customers', { mysql: true })).toEqual(['read app.customers']);
    expect(uses('SELECT * INTO orders FROM customers')).toEqual(['write app.orders', 'read app.customers']);
  });

  it('reads the query of a cursor', () => {
    expect(uses('DECLARE c CURSOR FOR SELECT id FROM orders; OPEN c; FETCH NEXT FROM c INTO @id;')).toEqual(['read app.orders']);
  });

  it('skips dollar quoted and E strings, but reads a body quoted with dollars', () => {
    expect(uses("SELECT $$ FROM orders $$, $tag$ it's FROM orders $tag$ FROM customers")).toEqual(['read app.customers']);
    expect(uses("SELECT E'a\\' FROM orders' FROM customers")).toEqual(['read app.customers']);
    expect(uses('CREATE FUNCTION f() RETURNS int AS $f$ SELECT 1 FROM orders $f$ LANGUAGE sql')).toEqual(['read app.orders']);
    expect(uses('SELECT 1 FROM customers WHERE id = $1 AND x = $2')).toEqual(['read app.customers']);
  });

  it('follows parentheses in the FROM list', () => {
    expect(uses('SELECT 1 FROM (orders JOIN customers ON 1 = 1)')).toEqual(['read app.orders', 'read app.customers']);
    expect(uses('SELECT 1 FROM (SELECT 1) x, orders')).toEqual(['read app.orders']);
    expect(uses('SELECT 1 FROM generate_series(orders, customers)')).toEqual([]);
  });

  it('takes a table named like a keyword', () => {
    const known: KnownObject[] = ['order', 'group', 'user'].map((name) => ({ schema: 'app', name, kind: 'table' }));
    const read = (sql: string): string[] => usesInSql(sql, known, { defaultSchema: 'app' }).map((u) => u.name);
    expect(read('SELECT 1 FROM order, group, user ORDER BY 1')).toEqual(['order', 'group', 'user']);
  });

  it('reads 100 KB quickly', () => {
    const sql = `${'WITH a AS (SELECT 1) SELECT x FROM orders o JOIN customers c ON 1 = 1 WHERE y IN (1, 2); '.repeat(1200)}`;
    expect(sql.length).toBeGreaterThan(100_000);
    expectBestTime(100, () => {
      const start = performance.now();
      expect(uses(sql)).toEqual(['read app.orders', 'read app.customers']);
      return performance.now() - start;
    });
  });

  it('takes a bracket right after a word as a quoted name where the engine has no arrays', () => {
    expect(uses('SELECT 1 FROM[app].[order items]', { brackets: true })).toEqual(['read app.order items']);
    expect(uses('SELECT 1 FROM[orders]', { brackets: true })).toEqual(['read app.orders']);
  });

  it('calls a routine after = only in EXEC, not where a variable takes a column of the same name', () => {
    expect(uses('EXEC @result = refresh_totals')).toEqual(['call app.refresh_totals']);
    expect(uses('EXECUTE @result = app.refresh_totals @id = 1')).toEqual(['call app.refresh_totals']);
    expect(uses('SELECT @value = refresh_totals FROM customers')).toEqual(['read app.customers']);
  });

  describe('in T-SQL', () => {
    const tsql = (sql: string): string[] => uses(sql, { brackets: true, database: 'Shop' });

    it('leaves out names of other databases and servers, and takes db..name', () => {
      expect(tsql('SELECT 1 FROM shop.app.orders JOIN [Shop]..customers ON 1 = 1')).toEqual(['read app.orders', 'read app.customers']);
      expect(tsql('SELECT 1 FROM archive.app.orders, archive..customers, remote.shop.app.orders')).toEqual([]);
      expect(tsql('UPDATE archive..orders SET id = 1')).toEqual([]);
    });

    it('writes the only table of a common table expression that is changed', () => {
      expect(tsql('WITH d AS (SELECT * FROM orders) DELETE FROM d WHERE n > 1')).toEqual(['read app.orders', 'write app.orders']);
      expect(tsql(';WITH d AS (SELECT * FROM orders) UPDATE x SET x.id = 1 FROM d AS x')).toEqual(['read app.orders', 'write app.orders']);
      expect(tsql('WITH t AS (SELECT * FROM orders) MERGE t USING customers s ON 1 = 1 WHEN MATCHED THEN DELETE;')).toEqual([
        'read app.orders',
        'write app.orders',
        'read app.customers',
      ]);
      expect(tsql('WITH d AS (SELECT * FROM orders) INSERT INTO customers SELECT * FROM d')).toEqual(['read app.orders', 'write app.customers']);
      expect(tsql('WITH j AS (SELECT * FROM orders, customers) UPDATE j SET id = 1')).toEqual(['read app.orders', 'read app.customers']);
    });

    it('tells apart names that differ in case only, and ignores case otherwise', () => {
      const known: KnownObject[] = [
        { schema: 'dbo', name: 'Item', kind: 'table' },
        { schema: 'dbo', name: 'item', kind: 'table' },
        { schema: 'dbo', name: 'Box', kind: 'table' },
      ];
      const read = (sql: string): string[] => usesInSql(sql, known, { defaultSchema: 'dbo', database: 'x' }).map((u) => u.name);
      expect(read('SELECT 1 FROM Item')).toEqual(['Item']);
      expect(read('SELECT 1 FROM DBO.item')).toEqual(['item']);
      expect(read('SELECT 1 FROM BOX')).toEqual(['Box']);
    });
  });
});
