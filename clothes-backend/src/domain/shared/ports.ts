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
 * Ejecuta un trabajo asíncrono de forma atómica: si rechaza, nada de lo que
 * escribió queda; si termina, todo queda firme.
 *
 * Los repositorios son asíncronos (un motor remoto como Postgres lo exige), así
 * que el trabajo cruza `await` y, mientras espera, otras peticiones siguen
 * corriendo. Por eso la transacción pertenece al **contexto asíncrono** de quien
 * la abre: lo que el trabajo espere (repositorios, otros casos de uso) participa
 * en ella sin pasar nada a mano, y lo que corre fuera de ella no la ve. Cada
 * adaptador decide cómo lo logra (SQLite serializa las transacciones y hace
 * esperar lo ajeno; Postgres usa una transacción propia por contexto).
 *
 * Un `run` dentro de otro, en el mismo contexto, solo ejecuta el trabajo: si
 * falla, se deshace la transacción externa.
 *
 * Dentro del trabajo solo van repositorios y cálculos: nada de correo, archivos
 * ni llamadas externas, que alargan la transacción y no se pueden deshacer.
 */
export interface TransactionRunner {
  run<T>(work: () => Promise<T>): Promise<T>;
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
