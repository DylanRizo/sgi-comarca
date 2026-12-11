'use client';
import Link from 'next/link';
import type { Route } from 'next';
import { ClipboardCheck, PackagePlus, ShoppingCart, Truck } from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';

const actions = [
  {
    label: 'Nuevo producto',
    href: '/products/new',
    permission: 'products.manage',
    Icon: PackagePlus,
  },
  {
    label: 'Registrar entrada',
    href: '/inventory/receipts/new',
    permission: 'stock-receipts.create',
    Icon: Truck,
  },
  {
    label: 'Registrar venta',
    href: '/sales?create=1',
    permission: 'sales.create',
    Icon: ShoppingCart,
  },
  {
    label: 'Nuevo conteo',
    href: '/inventory/counts?create=1',
    permission: 'inventory.audit.create',
    Icon: ClipboardCheck,
  },
  {
    label: 'Completar valoraciones',
    href: '/inventory/valuations',
    permission: 'inventory.valuation.manage',
    Icon: ClipboardCheck,
  },
] as const;

export function OperationLinks() {
  const { state } = useAuth();
  if (state.kind !== 'authenticated') return null;
  const visibleActions = actions.filter(({ permission }) =>
    state.session.permissions.includes(permission),
  );
  if (visibleActions.length === 0) return null;

  return (
    <section
      aria-labelledby="operation-actions-title"
      className="detail-section"
    >
      <div className="section-heading">
        <h2 id="operation-actions-title">Acciones rápidas</h2>
      </div>
      <div className="operation-toolbar overview-actions">
        {visibleActions.map(({ label, href, Icon }) => (
          <Link className="secondary-link" key={href} href={href as Route}>
            <Icon size={18} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </div>
    </section>
  );
}
