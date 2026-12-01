import type { EmailMessage } from '@/domain/shared/ports';

/**
 * Plantillas de correo. Mismo texto que `clothes-cms/src/api/mailer`, con los
 * datos del usuario escapados en el HTML.
 */

const BRAND = 'Clothes Saldos Americanos';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replaceAll(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

export interface RegistrationApprovalEmail {
  /** Correo del administrador */
  to: string;
  username: string;
  email: string;
  code: string;
}

/** Al administrador: alguien quiere registrarse y este es el código para aprobarlo */
export function registrationApprovalEmail({ to, username, email, code }: RegistrationApprovalEmail): EmailMessage {
  return {
    to,
    subject: `${username} está intentando registrarse | ${BRAND}`,
    text: `Registro de nuevo usuario.\nUsuario: ${username}\nEmail: ${email}\nCódigo: ${code}\n`,
    html: `<h1>Registro de nuevo usuario</h1>
<p>Buen día, <strong>${escapeHtml(username)}</strong> ha solicitado su registro en el sistema de ${BRAND} con este correo electrónico: <strong>${escapeHtml(email)}</strong>.</p>
<p>Si fuiste tú quien solicitó el registro, por favor compártele este código para completar su registro: <strong>${code}</strong>.</p>`,
  };
}

export interface PasswordResetEmail {
  to: string;
  username: string;
  code: string;
}

/** Al usuario: el código para cambiar su contraseña */
export function passwordResetEmail({ to, username, code }: PasswordResetEmail): EmailMessage {
  return {
    to,
    subject: `Cambia tu contraseña | ${BRAND}`,
    text: `Cambio de contraseña.\nUsuario: ${username}\nEmail: ${to}\nCódigo: ${code}\n`,
    html: `<h1>Cambia tu contraseña con este código</h1>
<p>Buen día, <strong>${escapeHtml(username)}</strong>. Se ha solicitado cambiar la contraseña de tu usuario en el sistema de ${BRAND}, si de verdad solicitaste un cambio de contraseña ingresa este código: <strong>${code}</strong>.</p>`,
  };
}
