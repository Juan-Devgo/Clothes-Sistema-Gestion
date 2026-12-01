import { useQueryClient } from '@tanstack/react-query';
import { customersApi } from '@/features/customers/api';
import { productsApi } from '@/features/products/api';
import { salesApi } from '@/features/sales/api';
import { accountsKey } from './api';

/** Un abono o un cargo mueve la cuenta, sus compras, el estado del cliente y el stock */
export function useAccountRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [accountsKey, salesApi.key, customersApi.key, productsApi.key].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
