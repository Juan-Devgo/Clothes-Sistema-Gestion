import { describe, expect, test } from 'bun:test';
import { S3PhotoStorage } from '@/infrastructure/storage/s3-photo-storage';
import { PNG } from '../support/memory-photo-storage';

/**
 * Prueba contra un bucket real. Solo corre con `S3_TEST_BUCKET` (y región y
 * credenciales de AWS en el entorno, o `S3_ENDPOINT` para un servicio
 * compatible; ver `.env.example`). Usa un prefijo aleatorio y borra lo que escribe.
 */

const bucket = Bun.env.S3_TEST_BUCKET;
const region = Bun.env.AWS_REGION;
const endpoint = Bun.env.S3_ENDPOINT;
const configured = Boolean(bucket && (region || endpoint));

const suite = configured ? describe : describe.skip;
const skipReason = ' (omitido: define S3_TEST_BUCKET y AWS_REGION o S3_ENDPOINT)';

suite(`S3PhotoStorage contra un bucket real${configured ? '' : skipReason}`, () => {
  const prefix = `clothes-test-${crypto.randomUUID()}`;
  const storage = new S3PhotoStorage({
    client: new Bun.S3Client({ bucket, ...(region && { region }), ...(endpoint && { endpoint }) }),
    prefix,
  });

  test('guarda, lee, devuelve null si no existe y borra sin error lo que no existe', async () => {
    try {
      await storage.save('foto.png', PNG);
      await storage.save('otra.webp', PNG);
      expect(await storage.read('foto.png')).toEqual(new Uint8Array(PNG));
      expect(await storage.read('otra.webp')).toEqual(new Uint8Array(PNG));
      expect(await storage.read('nada.png')).toBeNull();

      await storage.delete('foto.png');
      expect(await storage.read('foto.png')).toBeNull();
      await storage.delete('foto.png');
    } finally {
      // Lo que quede del prefijo aleatorio se borra aunque la prueba falle
      await Promise.all(['foto.png', 'otra.webp'].map((key) => storage.delete(key)));
    }
  }, 30_000);
});
