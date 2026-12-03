import { createConfiguredApp } from '@/bootstrap';
import { loadEnv } from '@/config/env';
import { createLambdaHandler, type InvocationHandler } from '@/lambda/lambda-handler';

/**
 * Entrada de Lambda: arma la app una sola vez, en el arranque en frío (fase de
 * inicio de Lambda), y devuelve el manejador que atiende cada invocación.
 * Detrás de CloudFront todo va por HTTPS: la cookie de sesión siempre es `Secure`.
 * Lo que falle aquí (variables, base) lo reporta el runtime como error de arranque.
 */
export async function createHandler(): Promise<InvocationHandler> {
  return createLambdaHandler(await createConfiguredApp(loadEnv(), { secureCookies: true }));
}
