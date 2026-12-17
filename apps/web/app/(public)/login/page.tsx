import { Suspense } from 'react';

import { LoginForm } from '@/components/auth/login-form';
import { AuthShell } from '@/components/auth/auth-shell';
import { catalogLab } from '@/lib/environment';

export default function LoginPage() {
  return (
    <AuthShell
      description={
        catalogLab
          ? 'Solo datos ficticios. Usá la clave exclusiva del ensayo. Nunca ingresés tu contraseña del SGI real.'
          : 'Usa tus credenciales para entrar al sistema.'
      }
      title={catalogLab ? 'Ensayo de catálogo para ChatGPT' : 'Iniciar sesión'}
    >
      <Suspense fallback={<p role="status">Preparando formulario…</p>}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
