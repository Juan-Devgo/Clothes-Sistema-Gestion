import { Link, type LinkProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/** Pregunta + enlace destacado al pie de las tarjetas de acceso */
export function AuthLink({ question, to, children }: { question: string; to: LinkProps['to']; children: ReactNode }) {
  return (
    <p className="mt-2 text-sm text-gray-500">
      {question}{' '}
      <Link to={to} className="font-bold text-[#f5A2C0] transition-colors duration-300 hover:text-[#FFCADD]">
        {children}
      </Link>
    </p>
  );
}
