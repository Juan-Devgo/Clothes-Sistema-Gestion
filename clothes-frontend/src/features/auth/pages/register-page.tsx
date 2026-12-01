import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { authApi } from '../api';
import { AuthCard, Form, TextField } from '../components/auth-form';
import { AuthLink } from '../components/auth-link';
import { CodeForm } from '../components/code-form';
import { useFormMutation } from '@/hooks/use-form-mutation';
import { formValues } from '@/lib/form-data';

const FIELDS = ['username', 'email', 'password', 'passwordConfirm'] as const;

/**
 * Registro en dos pasos en la misma página: datos → código que recibe el
 * administrador. El correo pasa de un paso al otro en memoria, no en la URL.
 */
export function RegisterPage() {
  const [email, setEmail] = useState<string>();
  return email ? <VerifyStep email={email} /> : <FormStep onRequested={setEmail} />;
}

function FormStep({ onRequested }: { onRequested: (email: string) => void }) {
  const register = useFormMutation(authApi.register, ({ email }) => onRequested(email));
  const errors = register.fieldErrors;

  return (
    <AuthCard title="Crear Cuenta" subtitle="Formulario para registrarse en el sistema">
      <Form
        onSubmit={(form) => register.submit(formValues(form, FIELDS))}
        isPending={register.isPending}
        submitLabel="Registrarse"
        error={register.formError}
      >
        <TextField label="Nombre Completo" name="username" autoComplete="name" errors={errors.username} />
        <TextField label="Correo Electrónico" name="email" type="email" autoComplete="email" errors={errors.email} />
        <TextField label="Contraseña" name="password" type="password" autoComplete="new-password" errors={errors.password} />
        <TextField
          label="Confirmar Contraseña"
          name="passwordConfirm"
          type="password"
          autoComplete="new-password"
          errors={errors.passwordConfirm}
        />
      </Form>
      <div className="mx-2 my-4 text-center">
        <AuthLink question="¿Ya tienes una cuenta?" to="/login">
          Inicia Sesión
        </AuthLink>
      </div>
    </AuthCard>
  );
}

function VerifyStep({ email }: { email: string }) {
  const navigate = useNavigate();
  const verify = useFormMutation(authApi.verifyRegistration, async () => {
    toast.success('Cuenta creada. Ya puedes iniciar sesión.');
    await navigate({ to: '/login', replace: true });
  });

  return (
    <AuthCard
      title="Ingresa el Código que te Compartieron"
      subtitle={
        <>
          El administrador recibió un correo con el código <strong>para verificar tu cuenta.</strong>
        </>
      }
    >
      <CodeForm
        submitLabel="Verificar Cuenta"
        isPending={verify.isPending}
        onSubmit={(code) => verify.submit({ email, code })}
        errors={verify.fieldErrors.code}
        formError={verify.formError}
      />
    </AuthCard>
  );
}
