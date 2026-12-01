import type { AuthDeps } from './auth-deps';
import { ChangePassword, RequestPasswordReset, ResetPassword, VerifyPasswordResetCode } from './passwords';
import { RequestRegistration, VerifyRegistration } from './registration';
import { AuthenticateSession, Login, Logout } from './sessions';

/** Los casos de uso de autenticación, armados con las mismas dependencias */
export function buildAuthUseCases(deps: AuthDeps) {
  return {
    register: new RequestRegistration(deps),
    verifyRegistration: new VerifyRegistration(deps),
    login: new Login(deps),
    logout: new Logout(deps),
    authenticate: new AuthenticateSession(deps),
    requestPasswordReset: new RequestPasswordReset(deps),
    verifyPasswordResetCode: new VerifyPasswordResetCode(deps),
    resetPassword: new ResetPassword(deps),
    changePassword: new ChangePassword(deps),
  };
}

export type AuthUseCases = ReturnType<typeof buildAuthUseCases>;
