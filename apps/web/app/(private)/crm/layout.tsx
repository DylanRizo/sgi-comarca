import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Clientes' };

export default function CrmLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
