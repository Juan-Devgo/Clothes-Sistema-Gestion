import type { ListQueryOf } from '@/domain/shared/list-query';
import type { BulkRepository, CrudRepository } from '@/domain/shared/repository';
import type { Product, PRODUCT_LIST, ProductView } from './product';

/** Borrar un producto vendido lanza `ForeignKeyError` */
export interface ProductRepository
  extends CrudRepository<Product, ProductView, ListQueryOf<typeof PRODUCT_LIST>>,
    BulkRepository<Product> {}
