import toast from 'react-hot-toast';
import { authApi } from '../api';
import { Form, TextField } from '../components/auth-form';
import { useFormMutation } from '@/hooks/use-form-mutation';
import { formValues } from '@/lib/form-data';
import { PageHeader } from '@/pages/status-pages';

const FIELDS = ['currentPassword', 'password', 'passwordConfirm'] as const;

/** Cambio de contraseña con sesión. El backend cierra las demás sesiones. */
export function ChangePasswordPage() {
  const change = useFormMutation(authApi.changePassword);
  const errors = change.fieldErrors;

  const submit = (form: HTMLFormElement) =>
    change.submit(formValues(form, FIELDS), {
      onSuccess: () => {
        form.reset();
        toast.success('Contraseña actualizada.');
      },
    });

  return (
    <section className="flex flex-1 flex-col">
      <PageHeader title="Cambiar Contraseña" subtitle="Las demás sesiones abiertas se cerrarán." />
      <div className="w-full max-w-sm">
        <Form onSubmit={submit} isPending={change.isPending} submitLabel="Cambiar Contraseña" error={change.formError} className="px-1">
          <TextField
            label="Contraseña Actual"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            errors={errors.currentPassword}
          />
          <TextField label="Nueva Contraseña" name="password" type="password" autoComplete="new-password" errors={errors.password} />
          <TextField
            label="Confirmar Contraseña"
            name="passwordConfirm"
            type="password"
            autoComplete="new-password"
            errors={errors.passwordConfirm}
          />
        </Form>
      </div>
    </section>
  );
}
