import type { AuthContext } from '@/application/auth/auth-deps';

/** Variables que el middleware deja en el contexto de Hono */
export interface AppEnv {
  Variables: {
    /** Solo en rutas protegidas: la sesión ya validada */
    auth: AuthContext;
  };
}
