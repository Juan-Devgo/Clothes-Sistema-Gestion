import { queryOptions } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api/client';
import type { DataResponse } from '@/lib/api/types';

/** Usuario de la sesión (`PublicUser` del backend) */
export interface User {
  id: string;
  username: string;
  email: string;
}

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
  passwordConfirm: string;
}

export interface CodeInput {
  email: string;
  code: string;
}

export interface ResetPasswordInput extends CodeInput {
  newPassword: string;
  newPasswordConfirm: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  password: string;
  passwordConfirm: string;
}

export const authKeys = { me: ['auth', 'me'] as const };

/**
 * Usuario de la sesión, o `null` si no hay (401). No caduca sola: cambia al
 * entrar, salir o recibir un 401 (`onUnauthorized` del query client).
 */
export const meQuery = queryOptions({
  queryKey: authKeys.me,
  queryFn: async ({ signal }): Promise<User | null> => {
    try {
      return (await api.get<DataResponse<User>>('/auth/me', { signal })).data;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: Infinity,
});

const data = <T>(response: DataResponse<T>) => response.data;

export const authApi = {
  login: (input: { email: string; password: string }) =>
    api.post<DataResponse<User>>('/auth/login', input).then(data),
  logout: () => api.post<void>('/auth/logout'),
  register: (input: RegisterInput) => api.post<DataResponse<{ email: string }>>('/auth/register', input).then(data),
  verifyRegistration: (input: CodeInput) =>
    api.post<DataResponse<User>>('/auth/register/verify', input).then(data),
  requestPasswordReset: (input: { email: string }) =>
    api.post<DataResponse<{ email: string }>>('/auth/password/forgot', input).then(data),
  verifyResetCode: (input: CodeInput) => api.post<DataResponse<{ valid: true }>>('/auth/password/verify-code', input),
  resetPassword: (input: ResetPasswordInput) => api.post<void>('/auth/password/reset', input),
  changePassword: (input: ChangePasswordInput) => api.post<void>('/auth/password/change', input),
};
