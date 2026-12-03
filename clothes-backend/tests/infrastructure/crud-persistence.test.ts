import { describe, expect, test } from 'bun:test';
import { Customer, CUSTOMER_LIST } from '@/domain/customer/customer';
import { Event } from '@/domain/event/event';
import { Location } from '@/domain/location/location';
import { DuplicateKeyError, ForeignKeyError } from '@/domain/shared/errors';
import { parseListQuery } from '@/domain/shared/list-query';
import { Supplier, SUPPLIER_LIST } from '@/domain/supplier/supplier';
import { Order } from '@/domain/supply/order';
import { Supply, SUPPLY_LIST } from '@/domain/supply/supply';
import { countRows, describeEachEngine, insertSale, useTestDatabase } from '../support/engines';
import { FixedClock } from '../support/fakes';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');

const supplier = (id: string, name: string, extra = {}) =>
  Supplier.create({ name, offeredProducts: 'Telas', ...extra }, { id, now: NOW });

describeEachEngine('persistencia de módulos con listado', (engine) => {
  // 1 de julio en Bogotá: el día desde el que se ordenan los cumpleaños
  const db = useTestDatabase(engine, { clock: () => new FixedClock(new Date('2026-07-01T15:00:00.000Z')) });
  const supplierRepo = () => db().persistence.suppliers;
  const supplyRepo = () => db().persistence.supplies;
  const orderRepo = () => db().persistence.orders;

  describe('repositorio genérico (proveedores)', () => {
    test('save inserta y luego actualiza sin tocar created_at', async () => {
      const repo = supplierRepo();
      const created = supplier('sp-1', 'Telas SAS');
      await repo.save(created);
      await repo.save(created.update({ name: 'Telas Ltda' }, LATER));

      expect((await repo.findById('sp-1'))?.toSnapshot()).toMatchObject({
        name: 'Telas Ltda',
        createdAt: NOW.toISOString(),
        updatedAt: LATER.toISOString(),
      });
      expect(await repo.findById('nada')).toBeNull();
    });

    test('traduce la unicidad y las referencias rotas a errores del dominio', async () => {
      const repo = supplierRepo();
      await repo.save(supplier('sp-1', 'Telas SAS', { email: 'a@b.co' }));

      await expect(repo.save(supplier('sp-2', 'Telas SAS'))).rejects.toThrow(DuplicateKeyError);
      await expect(repo.save(supplier('sp-3', 'Otro', { locationId: 'no-existe' }))).rejects.toThrow(ForeignKeyError);
    });

    test('list busca sin distinguir mayúsculas, escapa comodines, ordena y pagina', async () => {
      const repo = supplierRepo();
      await repo.save(supplier('sp-1', 'beta', { offeredProducts: 'Telas 100%' }));
      await repo.save(supplier('sp-2', 'Alfa', { offeredProducts: 'Hilos' }));
      await repo.save(supplier('sp-3', 'gama', { offeredProducts: 'Botones' }));

      const names = async (raw: Record<string, string>) =>
        (await repo.list(parseListQuery(SUPPLIER_LIST, raw))).data.map((s) => s.name);

      expect(await names({})).toEqual(['Alfa', 'beta', 'gama']);
      expect(await names({ sort: 'name', dir: 'desc' })).toEqual(['gama', 'beta', 'Alfa']);
      expect(await names({ search: '100%' })).toEqual(['beta']);
      expect(await names({ search: '%' })).toEqual(['beta']);
      expect(await names({ search: 'TELAS' })).toEqual(['beta']);
      expect(await names({ search: 'telas', fields: 'name' })).toEqual([]);

      const page = await repo.list(parseListQuery(SUPPLIER_LIST, { pageSize: '2', page: '2' }));
      expect(page).toMatchObject({ total: 3, page: 2, pageSize: 2, pageCount: 2 });
      expect(page.data.map((s) => s.name)).toEqual(['gama']);
    });

    test('la vista trae la ubicación y cuenta los pedidos de todos sus insumos', async () => {
      await db().persistence.locations.save(
        Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'loc-1', now: NOW }),
      );
      await supplierRepo().save(supplier('sp-1', 'Telas SAS', { locationId: 'loc-1' }));
      await supplyRepo().save(Supply.create({ name: 'Hilo', state: 'STOCK', supplierId: 'sp-1' }, { id: 'su-1', now: NOW }));
      await supplyRepo().save(Supply.create({ name: 'Aguja', state: 'STOCK', supplierId: 'sp-1' }, { id: 'su-2', now: NOW }));
      for (const [id, supplyId] of [['o-1', 'su-1'], ['o-2', 'su-1'], ['o-3', 'su-2']] as const) {
        await orderRepo().save(Order.create({ quantity: 1 }, { id, now: NOW, supplyId }));
      }

      expect(await supplierRepo().findView('sp-1')).toMatchObject({
        location: { id: 'loc-1', name: 'AXM', label: 'Armenia' },
        ordersCount: 3,
      });
      expect(await supplyRepo().findView('su-1')).toMatchObject({ supplier: { id: 'sp-1', name: 'Telas SAS' }, ordersCount: 2 });
      expect(await supplierRepo().options()).toEqual([{ id: 'sp-1', name: 'Telas SAS' }]);

      const bySupplier = await supplyRepo().list(parseListQuery(SUPPLY_LIST, { search: 'telas', fields: 'supplier', sort: 'ordersCount' }));
      expect(bySupplier.data.map((s) => s.name)).toEqual(['Aguja', 'Hilo']);

      // Borrar la ubicación deja al proveedor sin ella; borrar el insumo se lleva sus pedidos
      await db().query(`DELETE FROM locations WHERE id = 'loc-1'`);
      expect((await supplierRepo().findView('sp-1'))?.location).toBeNull();
      expect(await supplyRepo().delete('su-1')).toBe(true);
      expect(await orderRepo().listBySupply('su-1')).toEqual([]);
      expect((await supplierRepo().findView('sp-1'))?.ordersCount).toBe(1);
    });

    test('pedidos de un insumo, del más reciente al más antiguo', async () => {
      await supplyRepo().save(Supply.create({ name: 'Hilo', state: 'STOCK' }, { id: 'su-1', now: NOW }));
      await orderRepo().save(Order.create({ quantity: 1 }, { id: 'o-1', now: NOW, supplyId: 'su-1' }));
      await orderRepo().save(Order.create({ quantity: 2 }, { id: 'o-2', now: LATER, supplyId: 'su-1' }));

      expect((await orderRepo().listBySupply('su-1')).map((o) => o.id)).toEqual(['o-2', 'o-1']);
      expect((await orderRepo().findById('o-1'))?.toSnapshot().quantity).toBe(1);
      expect(await orderRepo().delete('o-1')).toBe(true);
      expect(await orderRepo().delete('o-1')).toBe(false);
    });
  });

  describe('clientes', () => {
    const repo = () => db().persistence.customers;

    const customer = (id: string, firstName: string, birthdate: string | null, phone: string) =>
      Customer.create({ firstName, lastName: 'Pérez', phone, birthdate }, { id, now: NOW });

    test('ordenar por cumpleaños empieza por el más cercano a hoy y deja sin fecha al final', async () => {
      const customers = repo();
      await customers.save(customer('c-1', 'Enero', '1990-01-15', '+571'));
      await customers.save(customer('c-2', 'Julio', '1985-07-01', '+572'));
      await customers.save(customer('c-3', 'Junio', '2000-06-30', '+573'));
      await customers.save(customer('c-4', 'Nadie', null, '+574'));
      await customers.save(customer('c-5', 'Agosto', '1970-08-02', '+575'));

      const order = async (dir: string) =>
        (await customers.list(parseListQuery(CUSTOMER_LIST, { sort: 'birthdate', dir }))).data.map((c) => c.firstName);

      expect(await order('asc')).toEqual(['Julio', 'Agosto', 'Enero', 'Junio', 'Nadie']);
      expect(await order('desc')).toEqual(['Junio', 'Enero', 'Agosto', 'Julio', 'Nadie']);
    });

    test('busca por nombre completo y trae la cuenta', async () => {
      const customers = repo();
      await customers.save(customer('c-1', 'Ana', null, '+571'));
      await db().persistence.accounts.open({ id: 'acc-1', customerId: 'c-1', createdAt: NOW.toISOString() });

      const page = await customers.list(parseListQuery(CUSTOMER_LIST, { search: 'ana pérez' }));
      expect(page.data).toEqual([expect.objectContaining({ id: 'c-1', account: { id: 'acc-1', state: 'FREE' } })]);
    });

    test('no deja borrar un cliente con ventas; sin ventas borra también su cuenta', async () => {
      const customers = repo();
      await customers.save(customer('c-1', 'Ana', null, '+571'));
      await customers.save(customer('c-2', 'Eva', null, '+572'));
      await db().persistence.accounts.open({ id: 'acc-2', customerId: 'c-2', createdAt: NOW.toISOString() });
      await insertSale(db(), 'c-1');

      await expect(customers.delete('c-1')).rejects.toThrow(ForeignKeyError);
      await expect(customers.deleteAll()).rejects.toThrow(ForeignKeyError);
      expect(await customers.count()).toBe(2);

      expect(await customers.deleteMany(['c-2', 'no-existe'])).toBe(1);
      expect(await countRows(db(), 'accounts')).toBe(0);
      expect((await customers.findAll()).map((c) => c.id)).toEqual(['c-1']);
    });
  });

  describe('eventos', () => {
    test('vincula y desvincula clientes y los cuenta en la vista', async () => {
      const events = db().persistence.events;
      const customers = db().persistence.customers;
      await customers.save(Customer.create({ firstName: 'Ana', lastName: 'Pérez', phone: '+571' }, { id: 'c-1', now: NOW }));
      await events.save(
        Event.create(
          { name: 'Feria', description: 'Feria anual', validFrom: '2026-05-01', validTo: '2026-05-02' },
          { id: 'e-1', now: NOW },
        ),
      );

      expect(await events.linkCustomer('c-1', ['e-1', 'e-1'])).toBe(1);
      expect(await events.linkCustomer('c-1', ['e-1'])).toBe(0);
      await expect(events.linkCustomer('c-1', ['no-existe'])).rejects.toThrow(ForeignKeyError);
      expect(await events.findView('e-1')).toMatchObject({ customersCount: 1, productsCount: 0 });
      expect((await events.findByCustomer('c-1')).map((e) => e.id)).toEqual(['e-1']);

      expect(await events.unlinkCustomer('c-1', 'e-1')).toBe(true);
      expect(await events.unlinkCustomer('c-1', 'e-1')).toBe(false);
      expect(await events.findByCustomer('c-1')).toEqual([]);
    });
  });
});
