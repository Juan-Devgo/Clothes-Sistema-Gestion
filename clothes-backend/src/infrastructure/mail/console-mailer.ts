import type { EmailMessage, Mailer } from '@/domain/shared/ports';

/**
 * Solo para desarrollo sin SMTP: escribe el correo en la consola (con el
 * código incluido). En producción la configuración exige SMTP.
 */
export class ConsoleMailer implements Mailer {
  constructor(private readonly write: (line: string) => void = console.info) {}

  async send(message: EmailMessage): Promise<void> {
    this.write(`[correo] Para: ${message.to}\n[correo] Asunto: ${message.subject}\n${message.text}`);
  }
}
