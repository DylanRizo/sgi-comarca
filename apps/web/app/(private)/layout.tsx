import type { ReactNode } from 'react';

import { PrivateRoute } from '@/components/auth/private-route';
import { AuthenticatedShell } from '@/components/layout/authenticated-shell';
import { catalogLab } from '@/lib/environment';

export default function PrivateLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <PrivateRoute>
      {catalogLab ? (
        children
      ) : (
        <AuthenticatedShell>{children}</AuthenticatedShell>
      )}
    </PrivateRoute>
  );
}
