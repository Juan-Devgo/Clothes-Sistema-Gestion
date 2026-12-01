import type { Transporter } from 'nodemailer';
import type { EmailMessage, Mailer } from '@/domain/shared/ports';

/** Envía por SMTP con nodemailer. Recibe el transporte armado para poder probarlo. */
export class SmtpMailer implements Mailer {
  constructor(
    private readonly transport: Transporter,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}
