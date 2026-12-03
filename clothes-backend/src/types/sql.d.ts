/**
 * Un `.sql` importado con `with { type: 'text' }`: Bun lo entrega como texto y,
 * al empaquetar, lo incrusta en el resultado (no se lee del disco al correr).
 */
declare module '*.sql' {
  const sql: string;
  export default sql;
}
