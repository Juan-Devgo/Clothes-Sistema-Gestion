import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { authApi, authKeys, meQuery } from '../api';

const item = 'block w-full cursor-pointer px-4 py-2 text-left text-sm font-semibold transition-colors hover:bg-[#f7d0df]';

/** Nombre del usuario con menú: cambiar contraseña y cerrar sesión */
export function UserMenu() {
  const { data: user } = useQuery(meQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const logout = useMutation({
    mutationFn: authApi.logout,
    onSuccess: async () => {
      // Nada de la sesión anterior queda en caché.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== authKeys.me[0] });
      queryClient.setQueryData(authKeys.me, null);
      await navigate({ to: '/login', replace: true });
    },
  });

  if (!user) return null;

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label={`Cuenta de ${user.username}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex max-w-40 cursor-pointer items-center gap-2 rounded-full px-2 py-1 transition-colors hover:bg-[#f7d0df] lg:max-w-56"
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#F7D2E0] text-sm font-bold" aria-hidden>
          {user.username.charAt(0).toUpperCase()}
        </span>
        <span className="hidden truncate text-sm font-medium sm:block">{user.username}</span>
      </button>

      {open && (
        <div role="menu" className="absolute top-full right-0 z-50 mt-2 w-52 rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          <Link to="/control-panel/change-password" role="menuitem" className={item} onClick={() => setOpen(false)}>
            Cambiar Contraseña
          </Link>
          <button type="button" role="menuitem" className={item} disabled={logout.isPending} onClick={() => logout.mutate()}>
            {logout.isPending ? 'Cerrando...' : 'Cerrar Sesión'}
          </button>
        </div>
      )}
    </div>
  );
}
