/** The database drivers ship no types that fit here: `db-introspect.ts` checks what it uses of them at run time. */
declare module 'pg' {
  const driver: unknown;
  export default driver;
}
declare module 'mssql' {
  const driver: unknown;
  export default driver;
}
