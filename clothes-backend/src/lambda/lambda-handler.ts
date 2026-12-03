import { handle, type LambdaContext, type LambdaEvent } from '@hono/aws-lambda';
import type { Hono } from 'hono';
import type { Persistence } from '@/infrastructure/persistence/shared/persistence';

/**
 * Invocación directa (no HTTP) que aplica las migraciones pendientes:
 * `aws lambda invoke --function-name … --payload '{"action":"migrate"}' salida.json`.
 * Una petición por la URL de la función nunca tiene esta forma (trae
 * `requestContext` y el cuerpo va en `body`).
 */
export interface MigrateEvent {
  action: 'migrate';
}

export interface MigrateResult {
  applied: string[];
}

export type InvocationHandler = (event: unknown, context: LambdaContext) => Promise<unknown>;

export interface LambdaApp {
  app: Hono;
  persistence: Pick<Persistence, 'migrate'>;
}

function isMigrateEvent(event: unknown): event is MigrateEvent {
  if (typeof event !== 'object' || event === null || 'requestContext' in event) return false;
  return (event as { action?: unknown }).action === 'migrate';
}

/**
 * Manejador de Lambda: las peticiones de la URL de la función (eventos v2) van
 * a la app Hono con el adaptador oficial, que decodifica cuerpos en base64,
 * arma `Cookie` desde `cookies`, devuelve cada `Set-Cookie` en `cookies` y
 * codifica en base64 las respuestas binarias (fotos). La acción `migrate`
 * aplica las migraciones.
 */
export function createLambdaHandler({ app, persistence }: LambdaApp): InvocationHandler {
  const http = handle(app);

  return async (event, context): Promise<unknown> => {
    if (isMigrateEvent(event)) {
      const applied = await persistence.migrate();
      console.log(applied.length > 0 ? `Migraciones aplicadas: ${applied.join(', ')}` : 'La base ya estaba al día.');
      return { applied } satisfies MigrateResult;
    }
    return http(event as LambdaEvent, context);
  };
}
