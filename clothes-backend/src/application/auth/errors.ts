import {
  ConflictError,
  DuplicateKeyError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '@/domain/shared/errors';

const INVALID_CODE = 'Código inválido o expirado.';

export const invalidCode = () => new ValidationError({ code: [INVALID_CODE] }, INVALID_CODE);

export const invalidCredentials = () => new UnauthorizedError('Correo o contraseña incorrectos.');

export const noSession = () => new UnauthorizedError('No hay sesión activa.');

export const tooManyAttempts = () =>
  new TooManyRequestsError('Demasiados intentos. Espera unos minutos e intenta de nuevo.');

export const emailAlreadyRegistered = () => new ConflictError('El correo electrónico ya está registrado.');

export const usernameTaken = () => new ConflictError('El nombre de usuario ya está en uso.');

export const wrongCurrentPassword = () =>
  new ValidationError({ currentPassword: ['La contraseña actual es incorrecta.'] });

/** Traduce el choque de unicidad al guardar un usuario */
export async function withUserConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DuplicateKeyError) {
      throw error.fields.includes('username') ? usernameTaken() : emailAlreadyRegistered();
    }
    throw error;
  }
}
