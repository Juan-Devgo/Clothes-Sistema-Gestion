import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { normalizeKeyPrefix } from '@/infrastructure/storage/photo-key';
import { S3PhotoStorage } from '@/infrastructure/storage/s3-photo-storage';
import { FakeS3Client, startFakeS3Server } from '../support/fake-s3';
import { PNG } from '../support/memory-photo-storage';

describe('S3PhotoStorage', () => {
  let client: FakeS3Client;
  let storage: S3PhotoStorage;

  beforeEach(() => {
    client = new FakeS3Client();
    storage = new S3PhotoStorage({ client });
  });

  test('guarda con el tipo de contenido de la extensión y lee los mismos bytes', async () => {
    await storage.save('foto.png', PNG);
    await storage.save('otra.webp', PNG);

    expect(client.objects.get('foto.png')?.type).toBe('image/png');
    expect(client.objects.get('otra.webp')?.type).toBe('image/webp');
    expect(await storage.read('foto.png')).toEqual(new Uint8Array(PNG));
  });

  test('leer lo que no existe devuelve null', async () => {
    expect(await storage.read('nada.jpg')).toBeNull();
  });

  test('borrar lo que no existe no es un error, ni siquiera si el servicio responde 404', async () => {
    await storage.save('foto.png', PNG);
    await storage.delete('foto.png');
    expect(await storage.read('foto.png')).toBeNull();

    await storage.delete('foto.png');
    client.strictDelete = true;
    await storage.delete('foto.png');
  });

  test('los demás errores del servicio no se tragan', async () => {
    client.failNext = 'AccessDenied';
    await expect(storage.read('foto.png')).rejects.toThrow('AccessDenied');
    client.failNext = 'AccessDenied';
    await expect(storage.delete('foto.png')).rejects.toThrow('AccessDenied');
    client.failNext = 'SlowDown';
    await expect(storage.save('foto.png', PNG)).rejects.toThrow('SlowDown');
  });

  test('rechaza las claves que no son un nombre de foto, antes de llamar a S3', async () => {
    for (const key of ['../fuera.png', 'a/b.png', 'foto.exe', '', 'foto']) {
      await expect(storage.save(key, PNG)).rejects.toThrow('Nombre de foto inválido');
      await expect(storage.read(key)).rejects.toThrow('Nombre de foto inválido');
      await expect(storage.delete(key)).rejects.toThrow('Nombre de foto inválido');
    }
    expect(client.objects.size).toBe(0);
  });

  test('con prefijo, todo pasa dentro de esa carpeta del bucket', async () => {
    const prefixed = new S3PhotoStorage({ client, prefix: '/prod/fotos/' });
    await prefixed.save('foto.png', PNG);

    expect([...client.objects.keys()]).toEqual(['prod/fotos/foto.png']);
    expect(await prefixed.read('foto.png')).toEqual(new Uint8Array(PNG));
    expect(await storage.read('foto.png')).toBeNull();

    await prefixed.delete('foto.png');
    expect(client.objects.size).toBe(0);
  });

  test('un prefijo inválido falla al construir', () => {
    expect(() => new S3PhotoStorage({ client, prefix: '../fuera' })).toThrow('Prefijo de fotos inválido');
  });
});

describe('normalizeKeyPrefix', () => {
  test('sin prefijo es la raíz; las barras de los extremos sobran', () => {
    expect(normalizeKeyPrefix()).toBe('');
    expect(normalizeKeyPrefix('')).toBe('');
    expect(normalizeKeyPrefix('fotos')).toBe('fotos/');
    expect(normalizeKeyPrefix('/a//b.v2/')).toBe('a/b.v2/');
  });

  test('rechaza tramos con . o .. o caracteres fuera de lo permitido', () => {
    for (const prefix of ['..', 'a/../b', './a', 'a b', 'a\\b', '/']) {
      expect(() => normalizeKeyPrefix(prefix)).toThrow('Prefijo de fotos inválido');
    }
  });
});

describe('S3PhotoStorage con Bun.S3Client contra un S3 local falso', () => {
  const server = startFakeS3Server();
  const client = new Bun.S3Client({
    bucket: 'fotos',
    endpoint: server.endpoint,
    region: 'us-east-1',
    accessKeyId: 'prueba',
    secretAccessKey: 'prueba',
  });
  const storage = new S3PhotoStorage({ client, prefix: 'pruebas' });

  afterAll(() => server.stop());

  test('guarda con su tipo, lee, devuelve null si no existe y borra sin error lo que no existe', async () => {
    await storage.save('foto.png', PNG);
    expect(server.objects.get('/fotos/pruebas/foto.png')?.type).toBe('image/png');
    expect(await storage.read('foto.png')).toEqual(new Uint8Array(PNG));

    await storage.delete('foto.png');
    expect(await storage.read('foto.png')).toBeNull();
    await storage.delete('foto.png');
  });
});
