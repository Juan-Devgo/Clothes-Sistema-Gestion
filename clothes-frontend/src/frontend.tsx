/**
 * Punto de entrada del navegador (lo carga `src/index.html`).
 */
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import toast from 'react-hot-toast';
import { App } from './app';
import { authKeys } from './features/auth/api';
import { createQueryClient } from './lib/query-client';
import { createAppRouter } from './router';

const queryClient = createQueryClient({
  notifyError: (message) => toast.error(message),
  // Sesión vencida: se olvida el usuario y el guard del panel manda a /login.
  onUnauthorized: () => {
    queryClient.setQueryData(authKeys.me, null);
    void router.invalidate();
  },
});
const router = createAppRouter({ queryClient });

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App router={router} queryClient={queryClient} />
    </StrictMode>,
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
