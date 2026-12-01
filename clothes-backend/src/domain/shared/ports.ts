/**
 * Contratos transversales que el dominio necesita y la infraestructura provee.
 */

export interface IdGenerator {
  next(): string;
}

export interface Clock {
  now(): Date;
}

/**
 * Ejecuta un trabajo de forma atómica: si lanza, nada de lo que escribió queda.
 *
 * Es síncrono a propósito: los repositorios lo son (bun:sqlite), y una
 * transacción que cruzara un `await` podría mezclarse con las consultas de otra
 * petición sobre la misma conexión. Lo asíncrono (correo, archivos) va fuera.
 */
export interface TransactionRunner {
  run<T>(work: () => T): T;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Envía correos. Asíncrono: nunca se llama dentro de una transacción. */
export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

/**
 * Cuenta intentos por clave (`login:ana@example.com`) dentro de una ventana.
 * `consume` devuelve `false` cuando ya no quedan.
 */
export interface RateLimiter {
  consume(key: string): boolean;
  reset(key: string): void;
}
