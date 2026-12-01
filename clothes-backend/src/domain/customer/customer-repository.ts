import type { ListQueryOf } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import type { Customer, CUSTOMER_LIST, CustomerView } from './customer';

/** Borrar un cliente borra su cuenta; si tiene ventas, lanza `ForeignKeyError` */
export interface CustomerRepository
  extends CrudRepository<Customer, CustomerView, ListQueryOf<typeof CUSTOMER_LIST>>,
    BulkRepository<Customer> {}
