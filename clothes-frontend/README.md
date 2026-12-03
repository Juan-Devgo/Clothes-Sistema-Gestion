# clothes-frontend

Panel de clothes: React 19, TanStack Router y Query, Tailwind. Bun sirve la app y reenvía `/api`
al backend, así la cookie de sesión queda en el mismo origen.

```bash
bun install
bun dev              # http://localhost:3000 (el backend debe estar en marcha)
bun test
bun run typecheck
bun run build
```

En AWS el frontend se sirve como archivos estáticos desde S3 detrás de CloudFront, compilado con
`bun run build.ts --public-path=/` (rutas absolutas: un enlace profundo como `/control-panel/products`
carga los mismos archivos). Ver [`../infra`](../infra/README.md).

## Acceso

| Ruta | Página |
|---|---|
| `/login` | Iniciar sesión; `?from=` vuelve a la página pedida |
| `/register` | Registro → código que recibe el administrador |
| `/reset-password` | Correo → código → nueva contraseña |
| `/control-panel/*` | Panel; sin sesión redirige a `/login` |
| `/control-panel/change-password` | Cambiar la contraseña (cierra las demás sesiones) |

## Panel

| Ruta | Módulo |
|---|---|
| `/control-panel` | Panel de control: indicadores por rango (`?range=`, `?stockLow=`) |
| `/control-panel/customers` | Clientes; la cuenta abre en pestañas Pagos, Compras, Productos y Eventos, con resumen en imagen (descargar o compartir por WhatsApp) |
| `/control-panel/products` | Productos |
| `/control-panel/sales` | Ventas: crear (con primer pago), editar, notas, detalles, borrar (avisa los pagos que se van) |
| `/control-panel/promos` | Promociones |
| `/control-panel/events` | Eventos |
| `/control-panel/suppliers` | Proveedores |
| `/control-panel/supplies` | Insumos y órdenes |

Las tablas guardan búsqueda, orden y página en la URL. Solo COP habilitado.
