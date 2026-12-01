/** Errores por campo: `{ name: ['El código es demasiado corto'] }` */
export type FieldErrors = Record<string, string[]>;

export abstract class DomainError extends Error {
  abstract readonly code: string;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** Los datos no cumplen las reglas del dominio */
export class ValidationError extends DomainError {
  readonly code = 'VALIDATION';

  constructor(
    readonly fieldErrors: FieldErrors,
    message = 'Error de validación.',
  ) {
    super(message);
  }
}

/** El registro pedido no existe */
export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';
}

/** La operación choca con el estado actual (p. ej. un valor que debe ser único) */
export class ConflictError extends DomainError {
  readonly code = 'CONFLICT';
}

/**
 * Lo lanza un repositorio cuando guardar violaría una restricción de unicidad.
 * El caso de uso decide qué mensaje darle al usuario.
 */
export class DuplicateKeyError extends DomainError {
  readonly code = 'DUPLICATE_KEY';

  constructor(readonly fields: string[] = []) {
    super(`Valor duplicado en: ${fields.join(', ') || 'desconocido'}`);
  }
}

/**
 * Lo lanza un repositorio cuando una clave foránea lo impide: la referencia no
 * existe (al guardar) u otro registro depende de este (al borrar).
 */
export class ForeignKeyError extends DomainError {
  readonly code = 'FOREIGN_KEY';

  constructor() {
    super('Violación de clave foránea');
  }
}

/** No hay sesión válida o las credenciales no coinciden */
export class UnauthorizedError extends DomainError {
  readonly code = 'UNAUTHORIZED';
}

/** Se superó el límite de intentos para esa operación */
export class TooManyRequestsError extends DomainError {
  readonly code = 'TOO_MANY_REQUESTS';
}

/** Falló un servicio externo (correo, almacenamiento) */
export class ExternalServiceError extends DomainError {
  readonly code = 'EXTERNAL_SERVICE';
}
