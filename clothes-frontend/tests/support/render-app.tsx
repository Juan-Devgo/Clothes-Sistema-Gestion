import { render } from '@testing-library/react';
import { createMemoryHistory } from '@tanstack/react-router';
import { App } from '@/app';
import { createQueryClient } from '@/lib/query-client';
import { createAppRouter } from '@/router';

/** Monta la app completa (router + query) en `path` con historial en memoria */
export function renderApp(path: string, { notifyError = () => {} }: { notifyError?: (message: string) => void } = {}) {
  const queryClient = createQueryClient({ notifyError });
  const router = createAppRouter({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) });
  render(<App router={router} queryClient={queryClient} />);
  return { router, queryClient };
}
