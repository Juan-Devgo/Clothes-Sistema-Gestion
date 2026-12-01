import { Logo } from '@/components/ui/logo';

const HELP = ['Preguntas Frecuentes', 'Soporte Técnico', 'Reportar un Error', 'Documentación'];
const LEGAL = ['Términos y Condiciones', 'Política de Privacidad', 'Aviso de Cookies'];

function LinkColumn({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="mb-1 font-semibold text-gray-800">{title}</h4>
      {/* Sin página todavía, igual que en la app anterior */}
      {items.map((item) => (
        <a key={item} href="#" className="text-sm text-slate-500 transition-colors hover:text-[#FF4F90]">
          {item}
        </a>
      ))}
    </div>
  );
}

export function Footer() {
  return (
    <footer className="mx-2 mb-4 rounded-xl border border-rose-100 bg-white shadow-md sm:mx-4">
      <div className="grid grid-cols-1 gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-8 md:grid-cols-3 md:px-8">
        <div className="flex flex-col gap-2">
          <Logo />
          <p className="text-sm text-slate-500">Tu tienda de ropa y accesorios de confianza.</p>
        </div>
        <LinkColumn title="Ayuda" items={HELP} />
        <LinkColumn title="Legal" items={LEGAL} />
      </div>
      <div className="flex flex-col items-center justify-center border-t border-rose-100 px-4 py-3 sm:px-8">
        <p className="text-xs text-slate-600">Versión 0.1.0.</p>
        <p className="text-xs text-slate-600">🄯 2026 Luisa Nieto Clothes Saldos Americanos.</p>
      </div>
    </footer>
  );
}
