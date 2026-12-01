import { describe, expect, test } from 'bun:test';
import { createTestApp, dataOf, json, signedInRequester } from '../support/test-app';

describe('panel de control por HTTP', () => {
  test('GET /api/dashboard con rango, moneda y umbral en el query string', async () => {
    const request = await signedInRequester('x');
    const jean = await dataOf<{ id: string }>(
      await request('/api/products', json('POST', { name: 'Jean', priceMinor: 8_000_000, stock: 2 })),
    );

    const response = await request('/api/dashboard?range=week&currency=COP&stockLow=3');
    expect(response.status).toBe(200);
    const data = await dataOf<{ params: unknown; sales: { trend: unknown[] }; products: { lowStock: unknown[] } }>(response);
    expect(data.params).toEqual({ range: 'week', currency: 'COP', stockLowThreshold: 3 });
    expect(data.sales.trend).toHaveLength(8);
    expect(data.products.lowStock).toEqual([{ id: jean.id, name: 'Jean', stock: 2, category: null }]);
  });

  test('parámetros no válidos → 422 con el error del campo', async () => {
    const request = await signedInRequester('x');
    const response = await request('/api/dashboard?range=decade&stockLow=-1');
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: {
        fieldErrors: {
          range: ['Rango no válido.'],
          stockLow: ['El umbral de stock debe ser un entero mayor o igual a 0.'],
        },
      },
    });
  });

  test('exige sesión', async () => {
    const { app } = createTestApp();
    expect((await app.request('/api/dashboard')).status).toBe(401);
  });
});
