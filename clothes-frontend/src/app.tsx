import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { Toaster } from 'react-hot-toast';
import type { createAppRouter } from './router';

interface AppProps {
  router: ReturnType<typeof createAppRouter>;
  queryClient: QueryClient;
}

export function App({ router, queryClient }: AppProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster
        position="top-right"
        reverseOrder
        toastOptions={{
          duration: 4000,
          style: { background: '#363636', color: '#fff' },
          success: { style: { background: '#10b981' }, iconTheme: { primary: '#fff', secondary: '#10b981' } },
          error: { style: { background: '#ef4444' }, iconTheme: { primary: '#fff', secondary: '#ef4444' } },
        }}
      />
    </QueryClientProvider>
  );
}
