import { beforeEach, describe, expect, test } from 'bun:test';
import type { Container } from '@/container';
import { ConflictError, NotFoundError, ValidationError } from '@/domain/shared/errors';
import { asyncFieldErrorsOf } from '../support/errors';
import { countRows, describeEachEngine, insertSale, type TestDatabase } from '../support/engines';
import { useTestContainer } from '../support/test-app';

let c: Container;
let db: TestDatabase;

describeEachEngine('clientes y eventos', (engine) => {
  const container = useTestContainer(engine, { idPrefix: 'x' });
  beforeEach(() => {
    ({ container: c, db } = container());
  });

  const ana = { firstName: 'Ana', lastName: 'Pérez', phone: '+573001111111' };
  const eva = { firstName: 'Eva', lastName: 'Gómez', phone: '+573002222222' };
  const feria = { name: 'Feria', description: 'Feria anual', validFrom: '2026-05-01', validTo: '2026-05-10' };

  const accounts = () => countRows(db, 'accounts');

  describe('clientes', () => {
    test('crear un cliente le abre su cuenta libre', async () => {
      const created = await c.customers.create.execute(ana);

      expect(created).toMatchObject({ firstName: 'Ana', account: { id: expect.any(String), state: 'FREE' } });
      expect(await accounts()).toBe(1);
    });

    test('teléfono o correo repetido: conflicto con el mensaje de la app anterior y sin cuenta huérfana', async () => {
      await c.customers.create.execute(ana);

      await expect(c.customers.create.execute({ ...eva, phone: ana.phone })).rejects.toThrow(
        new ConflictError('Ya existe un cliente con ese correo electrónico o teléfono. Verifique los datos.'),
      );
      expect(await accounts()).toBe(1);
    });

    test('no se borra un cliente con ventas', async () => {
      const { id } = await c.customers.create.execute(ana);
      await insertSale(db, id);

      await expect(c.customers.delete.execute(id)).rejects.toThrow(
        new ConflictError('No se puede eliminar un cliente con ventas registradas.'),
      );
      await expect(c.customers.deleteMany.execute([id])).rejects.toThrow(ConflictError);
    });
  });

  describe('carga masiva', () => {
    test('agrega todas las filas en una transacción, cada una con su cuenta', async () => {
      await c.customers.create.execute(ana);

      expect(await c.customers.import.execute({ rows: [eva, { ...eva, phone: '+573003333333' }], mode: 'append' })).toEqual({
        created: 2,
        deleted: 0,
      });
      expect(await accounts()).toBe(3);
    });

    test('una fila inválida rechaza todo e indica la fila y el campo', async () => {
      let error: unknown;
      try {
        await c.customers.import.execute({ rows: [eva, { ...ana, phone: '300' }, { ...ana, firstName: 'A' }], mode: 'append' });
      } catch (e) {
        error = e;
      }

      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).message).toBe('Hay filas con errores.');
      expect((error as ValidationError).fieldErrors).toEqual({
        'rows.1.phone': ['El teléfono solo puede contener números y debe incluir el código de país que inicia con +'],
        'rows.2.firstName': ['El nombre es demasiado corto'],
      });
      expect(await c.customers.export.execute()).toEqual([]);
    });

    test('un duplicado deshace la carga entera y dice en qué fila', async () => {
      await expect(c.customers.import.execute({ rows: [ana, eva, ana], mode: 'append' })).rejects.toThrow(
        new ConflictError('Fila 3: Ya existe un cliente con ese correo electrónico o teléfono. Verifique los datos.'),
      );
      expect(await c.customers.export.execute()).toEqual([]);
      expect(await accounts()).toBe(0);
    });

    test('reemplazar exige confirmar el total actual', async () => {
      await c.customers.create.execute(ana);

      expect(await asyncFieldErrorsOf(() => c.customers.import.execute({ rows: [eva], mode: 'replace' }))).toEqual({
        confirm: ['Para reemplazar, confirme el total actual de registros (1).'],
      });
      expect(await c.customers.import.execute({ rows: [eva], mode: 'replace', confirm: 1 })).toEqual({ created: 1, deleted: 1 });
      expect((await c.customers.export.execute()).map((x) => x.firstName)).toEqual(['Eva']);
    });

    test('sin filas no hay nada que crear', async () => {
      expect(await asyncFieldErrorsOf(() => c.customers.import.execute({ rows: [], mode: 'append' }))).toEqual({
        rows: ['No hay registros para crear.'],
      });
    });

    test('edición y borrado masivos de una selección', async () => {
      const a = await c.customers.create.execute(ana);
      const b = await c.customers.create.execute(eva);

      expect(await c.customers.updateMany.execute({ ids: [a.id, b.id], changes: { tastes: 'Azul' } })).toEqual({ updated: 2 });
      expect(await c.customers.export.execute([b.id])).toEqual([expect.objectContaining({ id: b.id, tastes: 'Azul' })]);

      await expect(c.customers.updateMany.execute({ ids: [a.id, 'nada'], changes: { tastes: 'Rojo' } })).rejects.toThrow(
        new NotFoundError('Cliente no encontrado.'),
      );
      expect((await c.customers.get.execute(a.id)).tastes).toBe('Azul');
      await expect(c.customers.updateMany.execute({ ids: [a.id, b.id], changes: { phone: '+573009999999' } })).rejects.toThrow(
        ConflictError,
      );
      expect(await asyncFieldErrorsOf(() => c.customers.updateMany.execute({ ids: [a.id], changes: {} }))).toEqual({
        changes: ['No hay cambios para aplicar.'],
      });
      expect(await asyncFieldErrorsOf(() => c.customers.deleteMany.execute([]))).toEqual({ ids: ['No hay registros seleccionados.'] });

      expect(await c.customers.deleteMany.execute([a.id, b.id])).toEqual({ deleted: 2 });
      expect(await accounts()).toBe(0);
    });
  });

  describe('eventos', () => {
    test('CRUD con vigencia validada', async () => {
      const event = await c.events.create.execute(feria);
      expect(event).toMatchObject({ ...feria, customersCount: 0, productsCount: 0 });

      expect(await asyncFieldErrorsOf(() => c.events.update.execute(event.id, { validTo: '2026-04-01' }))).toEqual({
        validTo: ['La fecha final debe ser posterior o igual a la inicial'],
      });
      await c.events.delete.execute(event.id);
      await expect(c.events.get.execute(event.id)).rejects.toThrow(new NotFoundError('El evento no existe.'));
    });

    test('carga masiva de eventos', async () => {
      expect(await c.events.import.execute({ rows: [feria, { ...feria, name: 'Otra feria' }], mode: 'append' })).toEqual({
        created: 2,
        deleted: 0,
      });
      expect((await c.events.export.execute()).map((e) => e.name)).toEqual(['Feria', 'Otra feria']);
    });

    test('vincular eventos a un cliente', async () => {
      const customer = await c.customers.create.execute(ana);
      const a = await c.events.create.execute(feria);
      const b = await c.events.create.execute({ ...feria, name: 'Otra feria' });

      expect(await c.customerEvents.link.execute(customer.id, [a.id, b.id])).toEqual({ linked: 2 });
      expect((await c.customerEvents.list.execute(customer.id)).map((e) => e.name)).toEqual(['Feria', 'Otra feria']);
      expect((await c.events.get.execute(a.id)).customersCount).toBe(1);

      await c.customerEvents.unlink.execute(customer.id, a.id);
      expect(await c.customerEvents.list.execute(customer.id)).toHaveLength(1);
      await expect(c.customerEvents.unlink.execute(customer.id, a.id)).rejects.toThrow(
        new NotFoundError('El evento no está vinculado al cliente.'),
      );
    });

    test('vincular valida cliente, eventos y selección', async () => {
      const customer = await c.customers.create.execute(ana);

      await expect(c.customerEvents.link.execute('nada', ['e'])).rejects.toThrow(new NotFoundError('Cliente no encontrado.'));
      await expect(c.customerEvents.list.execute('nada')).rejects.toThrow(NotFoundError);
      await expect(c.customerEvents.link.execute(customer.id, ['nada'])).rejects.toThrow(
        new NotFoundError('Uno de los eventos no existe.'),
      );
      expect(await asyncFieldErrorsOf(() => c.customerEvents.link.execute(customer.id, []))).toEqual({
        eventIds: ['Debe seleccionar al menos un evento.'],
      });
    });
  });
});
