/** Secciones del panel, en el orden de la app anterior */
export const NAV_ITEMS = [
  { to: '/control-panel', label: 'Dashboard' },
  { to: '/control-panel/customers', label: 'Clientes' },
  { to: '/control-panel/products', label: 'Productos' },
  { to: '/control-panel/sales', label: 'Ventas' },
  { to: '/control-panel/promos', label: 'Promociones' },
  { to: '/control-panel/events', label: 'Eventos' },
  { to: '/control-panel/suppliers', label: 'Proveedores' },
  { to: '/control-panel/supplies', label: 'Insumos' },
] as const;

export type NavItem = (typeof NAV_ITEMS)[number];

/** El Dashboard solo está activo en su ruta exacta, no en las hijas */
export const activeOptionsFor = (item: NavItem) => ({ exact: item.to === '/control-panel' });
