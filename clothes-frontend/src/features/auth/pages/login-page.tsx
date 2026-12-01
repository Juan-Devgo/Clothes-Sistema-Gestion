import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useRouter } from '@tanstack/react-router';
import { authApi, authKeys, type User } from '../api';
import { AuthCard, Form, TextField } from '../components/auth-form';
import { AuthLink } from '../components/auth-link';
import { safeRedirect } from '../redirect';
import { useFormMutation } from '@/hooks/use-form-mutation';
import { formValues } from '@/lib/form-data';

const route = getRouteApi('/login');

export function LoginPage() {
  const { from } = route.useSearch();
  const router = useRouter();
  const queryClient = useQueryClient();

  const login = useFormMutation(authApi.login, async (user: User) => {
    queryClient.setQueryData(authKeys.me, user);
    await router.navigate({ href: safeRedirect(from), replace: true });
  });

  return (
    <AuthCard title="Iniciar Sesión" subtitle="Formulario para ingresar al sistema">
      <Form
        onSubmit={(form) => login.submit(formValues(form, ['email', 'password'] as const))}
        isPending={login.isPending}
        submitLabel="Ingresar"
        error={login.formError}
      >
        <TextField label="Correo Electrónico" name="email" type="email" autoComplete="email" errors={login.fieldErrors.email} />
        <TextField
          label="Contraseña"
          name="password"
          type="password"
          autoComplete="current-password"
          errors={login.fieldErrors.password}
        />
      </Form>
      <div className="mx-2 my-4 text-center">
        <AuthLink question="¿Olvidaste tu contraseña?" to="/reset-password">
          Reestablecer Contraseña
        </AuthLink>
        <AuthLink question="¿No tienes una cuenta?" to="/register">
          Regístrate
        </AuthLink>
      </div>
    </AuthCard>
  );
}
