import type { Context } from 'hono';
import * as z from 'zod';
import type { Container } from '@/container';
import { MAX_PHOTO_BYTES, MAX_PHOTO_MEGABYTES } from '@/domain/product/photo';
import { PRODUCT_LIST } from '@/domain/product/product';
import { ValidationError } from '@/domain/shared/errors';
import { UnsupportedMediaTypeError } from '../http-errors';
import { resourceRoutes, shape } from './crud';

const createBody = z.object({
  name: shape.text,
  priceMinor: shape.number,
  currency: shape.text.optional(),
  description: shape.text.nullish(),
  stock: shape.number.optional(),
  categoryCode: shape.text.nullish(),
  subcategoryCode: shape.text.nullish(),
});

const TOO_BIG = new ValidationError({ photo: [`La imagen no debe superar los ${MAX_PHOTO_MEGABYTES}MB`] });

/**
 * La foto llega como el cuerpo crudo con `Content-Type: image/*`. Un formulario
 * de otro sitio no puede enviar ese tipo sin preflight CORS (que la API no
 * concede), igual que con el JSON. El contenido real lo revisa el caso de uso.
 */
async function readPhoto(c: Context): Promise<Uint8Array> {
  const contentType = c.req.header('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('image/')) {
    throw new UnsupportedMediaTypeError('La foto debe enviarse como imagen (Content-Type: image/*).');
  }
  if (Number(c.req.header('content-length') ?? 0) > MAX_PHOTO_BYTES) throw TOO_BIG;

  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > MAX_PHOTO_BYTES) throw TOO_BIG;
  return bytes;
}

export function productRoutes(products: Container['products']) {
  return resourceRoutes(products, {
    list: PRODUCT_LIST,
    create: createBody,
    update: createBody.partial(),
    bulk: products,
    extra: (app) => {
      app
        .get('/options', async (c) => c.json({ data: await products.options.execute(c.req.query('date')) }))
        .get('/categories', async (c) => c.json({ data: await products.categories.execute() }))
        .get('/subcategories', async (c) => c.json({ data: await products.subcategories.execute() }))
        .post('/:id/retire', async (c) => c.json({ data: await products.retire.execute(c.req.param('id')) }))
        .post('/:id/reactivate', async (c) => c.json({ data: await products.reactivate.execute(c.req.param('id')) }))
        .get('/:id/photo', async (c) => {
          const photo = await products.getPhoto.execute(c.req.param('id'));
          return c.body(photo.bytes, 200, {
            'Content-Type': photo.contentType,
            'X-Content-Type-Options': 'nosniff',
            // La URL no cambia al reemplazar la foto: el navegador debe revalidar
            'Cache-Control': 'private, no-cache',
            'Content-Security-Policy': "default-src 'none'; sandbox",
          });
        })
        .put('/:id/photo', async (c) => {
          const bytes = await readPhoto(c);
          return c.json({ data: await products.setPhoto.execute(c.req.param('id'), bytes) });
        })
        .delete('/:id/photo', async (c) => c.json({ data: await products.removePhoto.execute(c.req.param('id')) }));
    },
  });
}
