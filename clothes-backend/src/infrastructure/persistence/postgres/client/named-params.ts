import type { SqlParams, SqlValue } from './sql-client';

export interface CompiledSql {
  /** El SQL con `$1`, `$2`… en lugar de `:nombre` */
  text: string;
  /** Nombre de cada `$n`, en orden: un nombre repetido usa el mismo número */
  names: string[];
}

const IDENTIFIER_START = /[A-Za-z_]/;
const IDENTIFIER_PART = /\w/;
const DOLLAR_TAG = /^\$(?:[A-Za-z_]\w*)?\$/;

/** Fin de un texto o identificador entre comillas (`'…'`, `"…"`); la comilla doble escapa */
function quotedEnd(sql: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < sql.length) {
    if (sql[index] !== quote) index += 1;
    else if (sql[index + 1] === quote) index += 2;
    else return index + 1;
  }
  return sql.length;
}

/** Fin de `marker` buscado desde `from`, o el final del SQL */
function endAfter(sql: string, marker: string, from: number): number {
  const end = sql.indexOf(marker, from);
  return end === -1 ? sql.length : end + marker.length;
}

/**
 * Fin (exclusivo) de lo que empieza en `start` y no lleva parámetros: textos,
 * identificadores entre comillas, comentarios y textos entre dólares. Si ahí
 * no empieza nada de eso, devuelve `start`.
 */
function skipLiteral(sql: string, start: number): number {
  const char = sql[start];
  const next = sql[start + 1];

  if (char === "'" || char === '"') return quotedEnd(sql, start, char);
  if (char === '-' && next === '-') {
    const end = sql.indexOf('\n', start);
    return end === -1 ? sql.length : end;
  }
  if (char === '/' && next === '*') return endAfter(sql, '*/', start + 2);
  if (char === '$') {
    const tag = DOLLAR_TAG.exec(sql.slice(start))?.[0];
    if (tag) return endAfter(sql, tag, start + tag.length);
  }
  return start;
}

/** Fin del nombre que empieza en `start` */
function identifierEnd(sql: string, start: number): number {
  let end = start;
  while (end < sql.length && IDENTIFIER_PART.test(sql.charAt(end))) end += 1;
  return end;
}

/**
 * Pasa `:nombre` a `$n` para los clientes que solo aceptan parámetros
 * posicionales. No toca los `::tipo`, los textos, los identificadores entre
 * comillas ni los comentarios.
 */
export function compileNamedParams(sql: string): CompiledSql {
  const names: string[] = [];
  let text = '';
  let index = 0;

  while (index < sql.length) {
    const literalEnd = skipLiteral(sql, index);
    const char = sql.charAt(index);

    if (literalEnd > index) {
      text += sql.slice(index, literalEnd);
      index = literalEnd;
    } else if (char === ':' && sql[index + 1] === ':') {
      text += '::';
      index += 2;
    } else if (char === ':' && IDENTIFIER_START.test(sql.charAt(index + 1))) {
      const end = identifierEnd(sql, index + 1);
      const name = sql.slice(index + 1, end);
      if (!names.includes(name)) names.push(name);
      text += `$${names.indexOf(name) + 1}`;
      index = end;
    } else {
      text += char;
      index += 1;
    }
  }

  return { text, names };
}

/** Valores de `names`, en orden. Si falta uno es un error, en vez de enlazar `NULL` en silencio. */
export function valuesFor(names: readonly string[], params: SqlParams = {}): SqlValue[] {
  return names.map((name) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Falta el parámetro :${name}`);
    return value;
  });
}
