import { Outlet } from '@tanstack/react-router';
import { Logo } from '@/components/ui/logo';
import { UserMenu } from '@/features/auth/components/user-menu';
import { Footer } from './footer';
import { MobileNavMenu } from './mobile-nav-menu';
import { NavLinks } from './nav-links';

/**
 * El panel ocupa exactamente el alto de la pantalla (las tablas hacen scroll
 * por dentro); el footer queda debajo y se ve al hacer scroll.
 */
export function ControlPanelLayout() {
  return (
    <div className="bg-linear-to-b from-white to-[#F3B3CB]">
      <div className="flex h-dvh flex-col overflow-hidden">
        <nav
          aria-label="Principal"
          className="relative mx-2 mt-2 flex flex-row items-center justify-between gap-2 rounded-xl border-b-4 border-[#F3B3CB] bg-white p-2 text-gray-800 shadow-md sm:mx-4 sm:mt-4 sm:p-3 md:p-4"
        >
          <div className="shrink-0">
            <Logo />
          </div>
          <div className="hidden min-w-0 flex-1 items-center md:flex">
            <NavLinks />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <UserMenu />
            <MobileNavMenu />
          </div>
        </nav>

        <main className="mx-2 my-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white p-3 text-gray-800 shadow-md sm:mx-4 sm:my-3 sm:p-4 md:p-6">
          <Outlet />
        </main>
      </div>
      <Footer />
    </div>
  );
}
