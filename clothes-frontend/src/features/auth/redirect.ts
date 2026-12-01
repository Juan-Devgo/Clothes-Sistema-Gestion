export const HOME = '/control-panel';

/**
 * Destino después de entrar. Solo rutas internas (`/algo`): `//otro.sitio` o
 * `https://...` en `?from=` sería un redireccionamiento abierto.
 */
export function safeRedirect(from: string | undefined): string {
  if (!from?.startsWith('/') || from.startsWith('//') || from.startsWith('/\\')) return HOME;
  return from;
}
