import { Hono, type Context } from 'hono';
import * as z from 'zod';
import { parseListQuery, type ListQuery, type ListSpec, type Page } from '@/domain/shared/list-query';
import { readJson } from '../request';

/**
 * Piezas comunes de las rutas de los módulos con listado. Los esquemas de
 * aquí solo revisan la **forma** del cuerpo; las reglas son del dominio.
 */

const requiredOr = (message: string) => ({
  error: (issue: { input: unknown }) => (issue.input === undefined ? 'Campo requerido' : message),
});

export const shape = {
  text: z.string(requiredOr('Debe ser texto')),
  number: z.number(requiredOr('Debe ser un número')),
  ids: z.array(z.string('Debe ser texto'), requiredOr('Debe ser una lista')),
  list: <T extends z.ZodType>(item: T) => z.array(item, requiredOr('Debe ser una lista')),
};

interface UseCase<A extends unknown[], R> {
  execute(...args: A): Promise<R>;
}

export interface CrudUseCases<C, U, V, Q extends ListQuery> {
  list: UseCase<[Q], Page<V>>;
  get: UseCase<[string], V>;
  create: UseCase<[C], V>;
  update: UseCase<[string, U], V>;
  delete: UseCase<[string], void>;
}

export interface BulkUseCases<C, U> {
  import: UseCase<[{ rows: readonly C[]; mode: 'append' | 'replace'; confirm?: number }], unknown>;
  updateMany: UseCase<[{ ids: readonly string[]; changes: U }], unknown>;
  deleteMany: UseCase<[readonly string[]], unknown>;
  export: UseCase<[readonly string[] | undefined], unknown>;
}

export interface ResourceOptions<C, U, Q extends ListQuery> {
  list: ListSpec;
  create: z.ZodType<C>;
  update: z.ZodType<U>;
  /** Rutas propias del módulo; van antes de `/:id` para que no las tape */
  extra?: (app: Hono) => void;
  bulk?: BulkUseCases<C, U>;
  /** Solo para inferir el tipo de la consulta */
  query?: Q;
}

/** `?ids=a,b` → `['a', 'b']`; sin `ids`, todos */
export function idsParam(c: Context): string[] | undefined {
  const raw = c.req.query('ids');
  return raw === undefined ? undefined : raw.split(',').filter(Boolean);
}

/** Carga, edición, borrado y exportación de varios registros a la vez */
function bulkRoutes<C, U>(app: Hono, useCases: BulkUseCases<C, U>, create: z.ZodType<C>, update: z.ZodType<U>) {
  const importBody = z.object({
    rows: z.array(create, requiredOr('Debe ser una lista')),
    mode: z.enum(['append', 'replace'], 'El modo debe ser append o replace').default('append'),
    confirm: shape.number.optional(),
  });
  const updateManyBody = z.object({ ids: shape.ids, changes: update });
  const deleteManyBody = z.object({ ids: shape.ids });

  app
    .get('/export', async (c) => c.json({ data: await useCases.export.execute(idsParam(c)) }))
    .post('/import', async (c) => c.json({ data: await useCases.import.execute(await readJson(c, importBody)) }, 201))
    .patch('/bulk', async (c) =>
      c.json({ data: await useCases.updateMany.execute(await readJson(c, updateManyBody)) }),
    )
    .delete('/bulk', async (c) => {
      const { ids } = await readJson(c, deleteManyBody);
      return c.json({ data: await useCases.deleteMany.execute(ids) });
    });
}

/** Listado paginado y CRUD de un módulo, más sus rutas propias y masivas */
export function resourceRoutes<C, U, V, Q extends ListQuery>(
  useCases: CrudUseCases<C, U, V, Q>,
  options: ResourceOptions<C, U, Q>,
): Hono {
  const app = new Hono();

  options.extra?.(app);
  if (options.bulk) bulkRoutes(app, options.bulk, options.create, options.update);

  app
    .get('/', async (c) => c.json(await useCases.list.execute(parseListQuery(options.list, c.req.query()) as Q)))
    .get('/:id', async (c) => c.json({ data: await useCases.get.execute(c.req.param('id')) }))
    .post('/', async (c) => c.json({ data: await useCases.create.execute(await readJson(c, options.create)) }, 201))
    .patch('/:id', async (c) => {
      const body = await readJson(c, options.update);
      return c.json({ data: await useCases.update.execute(c.req.param('id'), body) });
    })
    .delete('/:id', async (c) => {
      await useCases.delete.execute(c.req.param('id'));
      return c.body(null, 204);
    });

  return app;
}
