import * as z from 'zod';

/**
 * Reglas de los formularios de autenticación. Mismos límites y mensajes que
 * `clothes/types/auth/schemas.ts`.
 */

const EMAIL_MESSAGE = 'Ingrese un correo electrónico válido';
const REQUIRED = 'Campo requerido';
const PASSWORDS_DIFFER = 'Las contraseñas no coinciden';

/** Correo recortado y en minúsculas: es la llave con la que se busca al usuario */
export const emailField = z.string(EMAIL_MESSAGE).trim().toLowerCase().pipe(z.email(EMAIL_MESSAGE));

/** Las contraseñas no se recortan: un espacio también es parte de la clave */
function passwordField(prefix = 'La contraseña') {
  return z
    .string(REQUIRED)
    .min(8, `${prefix} debe tener al menos 8 caracteres`)
    .max(128, `${prefix} es demasiado larga`);
}

export const usernameField = z
  .string(REQUIRED)
  .trim()
  .min(8, 'El nombre debe tener al menos 8 caracteres')
  .max(128, 'El nombre es demasiado largo');

export const codeField = z
  .string(REQUIRED)
  .length(4, 'El código debe tener 4 dígitos')
  .regex(/^\d*$/, 'El código debe contener solo números');

export const registerSchema = z
  .object({
    username: usernameField,
    email: emailField,
    password: passwordField(),
    passwordConfirm: z.string(REQUIRED),
  })
  .refine((data) => data.password === data.passwordConfirm, {
    message: PASSWORDS_DIFFER,
    path: ['passwordConfirm'],
  });

export const loginSchema = z.object({
  email: emailField,
  password: passwordField(),
});

export const emailSchema = z.object({ email: emailField });

export const verifyCodeSchema = z.object({ email: emailField, code: codeField });

export const resetPasswordSchema = z
  .object({
    email: emailField,
    code: codeField,
    newPassword: passwordField(),
    newPasswordConfirm: z.string(REQUIRED),
  })
  .refine((data) => data.newPassword === data.newPasswordConfirm, {
    message: PASSWORDS_DIFFER,
    path: ['newPasswordConfirm'],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: passwordField('La contraseña actual'),
    password: passwordField(),
    passwordConfirm: z.string(REQUIRED),
  })
  .refine((data) => data.password === data.passwordConfirm, {
    message: PASSWORDS_DIFFER,
    path: ['passwordConfirm'],
  });

export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type EmailInput = z.input<typeof emailSchema>;
export type VerifyCodeInput = z.input<typeof verifyCodeSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
