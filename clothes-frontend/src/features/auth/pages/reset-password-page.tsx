import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { authApi } from '../api';
import { AuthCard, Form, TextField } from '../components/auth-form';
import { AuthLink } from '../components/auth-link';
import { CodeForm } from '../components/code-form';
import { useFormMutation } from '@/hooks/use-form-mutation';
import { formValues } from '@/lib/form-data';

type Step = { name: 'email' } | { name: 'code'; email: string } | { name: 'password'; email: string; code: string };

/** Recuperación en tres pasos: correo → código → nueva contraseña. Todo en memoria. */
export function ResetPasswordPage() {
  const [step, setStep] = useState<Step>({ name: 'email' });

  switch (step.name) {
    case 'email':
      return <EmailStep onSent={(email) => setStep({ name: 'code', email })} />;
    case 'code':
      return <CodeStep email={step.email} onVerified={(code) => setStep({ name: 'password', email: step.email, code })} />;
    case 'password':
      return <PasswordStep email={step.email} code={step.code} />;
  }
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const request = useFormMutation(authApi.requestPasswordReset, ({ email }) => onSent(email));

  return (
    <AuthCard
      title="¿Olvidaste tu Contraseña?"
      subtitle={
        <>
          Ingresa tu correo electrónico para recibir un <strong>código de restablecimiento.</strong>
        </>
      }
    >
      <Form
        onSubmit={(form) => request.submit(formValues(form, ['email'] as const))}
        isPending={request.isPending}
        pendingLabel="Enviando..."
        submitLabel="Enviar Código"
        error={request.formError}
      >
        <TextField label="Correo Electrónico" name="email" type="email" autoComplete="email" errors={request.fieldErrors.email} />
      </Form>
      <div className="mx-2 my-4 text-center">
        <AuthLink question="¿La recordaste?" to="/login">
          Inicia Sesión
        </AuthLink>
      </div>
    </AuthCard>
  );
}

function CodeStep({ email, onVerified }: { email: string; onVerified: (code: string) => void }) {
  const verify = useFormMutation(authApi.verifyResetCode, (_result, { code }) => onVerified(code));

  return (
    <AuthCard
      title="Ingresa el Código que Recibiste"
      subtitle={
        <>
          Ingresa el código que recibiste en tu correo para <strong>reestablecer tu contraseña.</strong>
        </>
      }
    >
      <CodeForm
        submitLabel="Verificar Código"
        isPending={verify.isPending}
        onSubmit={(code) => verify.submit({ email, code })}
        errors={verify.fieldErrors.code}
        formError={verify.formError}
      />
    </AuthCard>
  );
}

function PasswordStep({ email, code }: { email: string; code: string }) {
  const navigate = useNavigate();
  const reset = useFormMutation(authApi.resetPassword, async () => {
    toast.success('Contraseña actualizada. Inicia sesión con la nueva.');
    await navigate({ to: '/login', replace: true });
  });
  const errors = reset.fieldErrors;

  return (
    <AuthCard title="Cambia tu Contraseña" subtitle="Ingresa tu nueva contraseña para restablecer tu contraseña.">
      <Form
        onSubmit={(form) => reset.submit({ email, code, ...formValues(form, ['newPassword', 'newPasswordConfirm'] as const) })}
        isPending={reset.isPending}
        submitLabel="Cambiar Contraseña"
        error={reset.formError ?? errors.code?.[0]}
      >
        <TextField label="Nueva Contraseña" name="newPassword" type="password" autoComplete="new-password" errors={errors.newPassword} />
        <TextField
          label="Confirmar Contraseña"
          name="newPasswordConfirm"
          type="password"
          autoComplete="new-password"
          errors={errors.newPasswordConfirm}
        />
      </Form>
    </AuthCard>
  );
}
