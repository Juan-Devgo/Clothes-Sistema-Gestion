import { describe, expect, test } from 'bun:test';
import { compileNamedParams, valuesFor } from '@/infrastructure/persistence/postgres/client/named-params';

describe('parámetros con nombre a posicionales', () => {
  test('numera por orden de aparición y repite el número de un nombre repetido', () => {
    expect(compileNamedParams('SELECT * FROM t WHERE a = :a AND b = :b_2 OR a2 = :a')).toEqual({
      text: 'SELECT * FROM t WHERE a = $1 AND b = $2 OR a2 = $1',
      names: ['a', 'b_2'],
    });
  });

  test('no toca casts, textos, identificadores entre comillas, comentarios ni textos entre dólares', () => {
    const sql = [
      "SELECT x::text, ':no' AS \"col:no\", 'it''s :no'",
      '-- comentario :no',
      '/* bloque :no */ $$ cuerpo :no $$, $tag$ :no $tag$',
      'WHERE y = :si',
    ].join('\n');

    const { text, names } = compileNamedParams(sql);

    expect(names).toEqual(['si']);
    expect(text).toBe(sql.replace(':si', '$1'));
  });

  test('un texto sin cerrar llega hasta el final sin inventar parámetros', () => {
    expect(compileNamedParams("SELECT ':a")).toEqual({ text: "SELECT ':a", names: [] });
  });

  test('valores en orden; uno que falta es un error, NULL es un valor', () => {
    expect(valuesFor(['a', 'b'], { b: 2, a: null, extra: 'x' })).toEqual([null, 2]);
    expect(() => valuesFor(['a'], {})).toThrow('Falta el parámetro :a');
  });
});
