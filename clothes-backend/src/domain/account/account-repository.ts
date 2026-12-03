/** Cuenta recién abierta: libre y en la moneda por defecto */
export interface NewAccount {
  id: string;
  customerId: string;
  createdAt: string;
}

/**
 * Cuentas de los clientes. Por ahora solo se abren; el libro de cuentas llega
 * con las ventas.
 */
export interface AccountRepository {
  open(account: NewAccount): Promise<void>;
}
