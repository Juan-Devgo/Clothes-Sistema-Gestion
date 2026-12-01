import { beforeEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { Customer } from '@/domain/customer/customer';
import { Event } from '@/domain/event/event';
import { Location } from '@/domain/location/location';
import { DuplicateKeyError, ForeignKeyError } from '@/domain/shared/errors';
import { parseListQuery } from '@/domain/shared/list-query';
import { CUSTOMER_LIST } from '@/domain/customer/customer';
import { Supplier, SUPPLIER_LIST } from '@/domain/supplier/supplier';
import { Order } from '@/domain/supply/order';
import { Supply, SUPPLY_LIST } from '@/domain/supply/supply';
import { AccountDao } from '@/infrastructure/persistence/sqlite/dao/account-dao';
import { CustomerDao } from '@/infrastructure/persistence/sqlite/dao/customer-dao';
import { EventDao } from '@/infrastructure/persistence/sqlite/dao/event-dao';
import { LocationDao } from '@/infrastructure/persistence/sqlite/dao/location-dao';
import { OrderDao } from '@/infrastructure/persistence/sqlite/dao/order-dao';
import { SupplierDao } from '@/infrastructure/persistence/sqlite/dao/supplier-dao';
import { SupplyDao } from '@/infrastructure/persistence/sqlite/dao/supply-dao';
import { SqliteAccountRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-account-repository';
import { SqliteCustomerRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-customer-repository';
import { SqliteEventRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-event-repository';
import { SqliteLocationRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-location-repository';
import { SqliteOrderRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-order-repository';
import { SqliteSupplierRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-supplier-repository';
import { SqliteSupplyRepository } from '@/infrastructure/persistence/sqlite/repositories/sqlite-supply-repository';
import { FixedClock } from '../support/fakes';
import { insertSale, memoryDb } from '../support/sqlite';

const NOW = new Date('2026-07-01T15:00:00.000Z');
const LATER = new Date('2026-07-02T15:00:00.000Z');

let db: Database;
beforeEach(() => {
  db = memoryDb();
});

const supplierRepo = () => new SqliteSupplierRepository(new SupplierDao(db));
const supplyRepo = () => new SqliteSupplyRepository(new SupplyDao(db));
const orderRepo = () => new SqliteOrderRepository(new OrderDao(db));

const supplier = (id: string, name: string, extra = {}) =>
  Supplier.create({ name, offeredProducts: 'Telas', ...extra }, { id, now: NOW });

describe('repositorio genérico (proveedores)', () => {
  test('save inserta y luego actualiza sin tocar created_at', () => {
    const repo = supplierRepo();
    const created = supplier('sp-1', 'Telas SAS');
    repo.save(created);
    repo.save(created.update({ name: 'Telas Ltda' }, LATER));

    expect(repo.findById('sp-1')?.toSnapshot()).toMatchObject({
      name: 'Telas Ltda',
      createdAt: NOW.toISOString(),
      updatedAt: LATER.toISOString(),
    });
    expect(repo.findById('nada')).toBeNull();
  });

  test('traduce la unicidad y las referencias rotas a errores del dominio', () => {
    const repo = supplierRepo();
    repo.save(supplier('sp-1', 'Telas SAS', { email: 'a@b.co' }));

    expect(() => repo.save(supplier('sp-2', 'Telas SAS'))).toThrow(DuplicateKeyError);
    expect(() => repo.save(supplier('sp-3', 'Otro', { locationId: 'no-existe' }))).toThrow(ForeignKeyError);
  });

  test('list busca sin distinguir mayúsculas, escapa comodines, ordena y pagina', () => {
    const repo = supplierRepo();
    repo.save(supplier('sp-1', 'beta', { offeredProducts: 'Telas 100%' }));
    repo.save(supplier('sp-2', 'Alfa', { offeredProducts: 'Hilos' }));
    repo.save(supplier('sp-3', 'gama', { offeredProducts: 'Botones' }));

    const names = (raw: Record<string, string>) =>
      repo.list(parseListQuery(SUPPLIER_LIST, raw)).data.map((s) => s.name);

    expect(names({})).toEqual(['Alfa', 'beta', 'gama']);
    expect(names({ sort: 'name', dir: 'desc' })).toEqual(['gama', 'beta', 'Alfa']);
    expect(names({ search: '100%' })).toEqual(['beta']);
    expect(names({ search: '%' })).toEqual(['beta']);
    expect(names({ search: 'TELAS' })).toEqual(['beta']);
    expect(names({ search: 'telas', fields: 'name' })).toEqual([]);

    const page = repo.list(parseListQuery(SUPPLIER_LIST, { pageSize: '2', page: '2' }));
    expect(page).toMatchObject({ total: 3, page: 2, pageSize: 2, pageCount: 2 });
    expect(page.data.map((s) => s.name)).toEqual(['gama']);
  });

  test('la vista trae la ubicación y cuenta los pedidos de todos sus insumos', () => {
    new SqliteLocationRepository(new LocationDao(db)).save(
      Location.create({ name: 'AXM', label: 'Armenia' }, { id: 'loc-1', now: NOW }),
    );
    supplierRepo().save(supplier('sp-1', 'Telas SAS', { locationId: 'loc-1' }));
    supplyRepo().save(Supply.create({ name: 'Hilo', state: 'STOCK', supplierId: 'sp-1' }, { id: 'su-1', now: NOW }));
    supplyRepo().save(Supply.create({ name: 'Aguja', state: 'STOCK', supplierId: 'sp-1' }, { id: 'su-2', now: NOW }));
    for (const [id, supplyId] of [['o-1', 'su-1'], ['o-2', 'su-1'], ['o-3', 'su-2']] as const) {
      orderRepo().save(Order.create({ quantity: 1 }, { id, now: NOW, supplyId }));
    }

    expect(supplierRepo().findView('sp-1')).toMatchObject({
      location: { id: 'loc-1', name: 'AXM', label: 'Armenia' },
      ordersCount: 3,
    });
    expect(supplyRepo().findView('su-1')).toMatchObject({ supplier: { id: 'sp-1', name: 'Telas SAS' }, ordersCount: 2 });
    expect(supplierRepo().options()).toEqual([{ id: 'sp-1', name: 'Telas SAS' }]);

    const bySupplier = supplyRepo().list(parseListQuery(SUPPLY_LIST, { search: 'telas', fields: 'supplier', sort: 'ordersCount' }));
    expect(bySupplier.data.map((s) => s.name)).toEqual(['Aguja', 'Hilo']);

    // Borrar la ubicación deja al proveedor sin ella; borrar el insumo se lleva sus pedidos
    db.run(`DELETE FROM locations WHERE id = 'loc-1'`);
    expect(supplierRepo().findView('sp-1')?.location).toBeNull();
    expect(supplyRepo().delete('su-1')).toBe(true);
    expect(orderRepo().listBySupply('su-1')).toEqual([]);
    expect(supplierRepo().findView('sp-1')?.ordersCount).toBe(1);
  });

  test('pedidos de un insumo, del más reciente al más antiguo', () => {
    supplyRepo().save(Supply.create({ name: 'Hilo', state: 'STOCK' }, { id: 'su-1', now: NOW }));
    orderRepo().save(Order.create({ quantity: 1 }, { id: 'o-1', now: NOW, supplyId: 'su-1' }));
    orderRepo().save(Order.create({ quantity: 2 }, { id: 'o-2', now: LATER, supplyId: 'su-1' }));

    expect(orderRepo().listBySupply('su-1').map((o) => o.id)).toEqual(['o-2', 'o-1']);
    expect(orderRepo().findById('o-1')?.toSnapshot().quantity).toBe(1);
    expect(orderRepo().delete('o-1')).toBe(true);
    expect(orderRepo().delete('o-1')).toBe(false);
  });
});

describe('clientes', () => {
  // 1 de julio en Bogotá
  const clock = new FixedClock(new Date('2026-07-01T15:00:00.000Z'));
  const repo = () => new SqliteCustomerRepository(new CustomerDao(db), clock);

  const customer = (id: string, firstName: string, birthdate: string | null, phone: string) =>
    Customer.create({ firstName, lastName: 'Pérez', phone, birthdate }, { id, now: NOW });

  test('ordenar por cumpleaños empieza por el más cercano a hoy y deja sin fecha al final', () => {
    const customers = repo();
    customers.save(customer('c-1', 'Enero', '1990-01-15', '+571'));
    customers.save(customer('c-2', 'Julio', '1985-07-01', '+572'));
    customers.save(customer('c-3', 'Junio', '2000-06-30', '+573'));
    customers.save(customer('c-4', 'Nadie', null, '+574'));
    customers.save(customer('c-5', 'Agosto', '1970-08-02', '+575'));

    const order = (dir: string) =>
      customers.list(parseListQuery(CUSTOMER_LIST, { sort: 'birthdate', dir })).data.map((c) => c.firstName);

    expect(order('asc')).toEqual(['Julio', 'Agosto', 'Enero', 'Junio', 'Nadie']);
    expect(order('desc')).toEqual(['Junio', 'Enero', 'Agosto', 'Julio', 'Nadie']);
  });

  test('busca por nombre completo y trae la cuenta', () => {
    const customers = repo();
    customers.save(customer('c-1', 'Ana', null, '+571'));
    new SqliteAccountRepository(new AccountDao(db)).open({ id: 'acc-1', customerId: 'c-1', createdAt: NOW.toISOString() });

    const page = customers.list(parseListQuery(CUSTOMER_LIST, { search: 'ana pérez' }));
    expect(page.data).toEqual([expect.objectContaining({ id: 'c-1', account: { id: 'acc-1', state: 'FREE' } })]);
  });

  test('no deja borrar un cliente con ventas; sin ventas borra también su cuenta', () => {
    const customers = repo();
    customers.save(customer('c-1', 'Ana', null, '+571'));
    customers.save(customer('c-2', 'Eva', null, '+572'));
    new SqliteAccountRepository(new AccountDao(db)).open({ id: 'acc-2', customerId: 'c-2', createdAt: NOW.toISOString() });
    insertSale(db, 'c-1');

    expect(() => customers.delete('c-1')).toThrow(ForeignKeyError);
    expect(() => customers.deleteAll()).toThrow(ForeignKeyError);
    expect(customers.count()).toBe(2);

    expect(customers.deleteMany(['c-2', 'no-existe'])).toBe(1);
    expect(db.query('SELECT COUNT(*) AS n FROM accounts').get()).toEqual({ n: 0 });
    expect(customers.findAll().map((c) => c.id)).toEqual(['c-1']);
  });
});

describe('eventos', () => {
  test('vincula y desvincula clientes y los cuenta en la vista', () => {
    const events = new SqliteEventRepository(new EventDao(db));
    const customers = new SqliteCustomerRepository(new CustomerDao(db), new FixedClock());
    customers.save(Customer.create({ firstName: 'Ana', lastName: 'Pérez', phone: '+571' }, { id: 'c-1', now: NOW }));
    events.save(
      Event.create(
        { name: 'Feria', description: 'Feria anual', validFrom: '2026-05-01', validTo: '2026-05-02' },
        { id: 'e-1', now: NOW },
      ),
    );

    expect(events.linkCustomer('c-1', ['e-1', 'e-1'])).toBe(1);
    expect(events.linkCustomer('c-1', ['e-1'])).toBe(0);
    expect(() => events.linkCustomer('c-1', ['no-existe'])).toThrow(ForeignKeyError);
    expect(events.findView('e-1')).toMatchObject({ customersCount: 1, productsCount: 0 });
    expect(events.findByCustomer('c-1').map((e) => e.id)).toEqual(['e-1']);

    expect(events.unlinkCustomer('c-1', 'e-1')).toBe(true);
    expect(events.unlinkCustomer('c-1', 'e-1')).toBe(false);
    expect(events.findByCustomer('c-1')).toEqual([]);
  });
});
