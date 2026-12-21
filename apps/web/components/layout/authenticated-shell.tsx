'use client';

import {
  ArrowLeftRight,
  Bot,
  Boxes,
  CalendarCheck,
  CalendarClock,
  ChartColumn,
  ChartLine,
  ClipboardList,
  FileText,
  House,
  KeyRound,
  Columns3,
  Layers3,
  ListFilter,
  ListOrdered,
  Menu,
  Package,
  Settings,
  ShoppingCart,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { LogoutButton } from '@/components/auth/logout-button';
import { ThemeControl } from '@/components/layout/theme-control';
import { useAuth } from '@/providers/auth-provider';

/**
 * FASE 10A. Icons are decorative: every link keeps its visible text, and the
 * glyph is hidden from assistive technology, so the accessible name is
 * unchanged and the Playwright suite keeps selecting on the same labels
 * (ADR-012).
 */
function NavIcon({ icon: Icon }: Readonly<{ icon: LucideIcon }>) {
  return <Icon aria-hidden="true" className="nav-icon" size={17} />;
}

const inventoryNavigation = [
  { href: '/products', icon: Package, label: 'Productos' },
  { href: '/inventory', icon: Boxes, label: 'Inventario' },
  { href: '/inventory/movements', icon: ArrowLeftRight, label: 'Movimientos' },
] as const;

// Physical counts sit behind their own capability, unlike the inventory reads
// above, so they are filtered separately (FASE 9C).
const countNavigation = [
  {
    href: '/inventory/counts',
    icon: ClipboardList,
    label: 'Conteos',
    permission: 'inventory.audit.create',
  },
] as const;

const salesNavigation = [
  { href: '/sales', icon: ShoppingCart, label: 'Ventas' },
] as const;

const financesNavigation = [
  {
    href: '/finances',
    icon: Wallet,
    label: 'Finanzas',
    permission: 'finances.read',
  },
  {
    href: '/finances/treasury',
    icon: Wallet,
    label: 'Tesorería',
    permission: 'treasury.read',
  },
  {
    href: '/closings',
    icon: CalendarCheck,
    label: 'Cierres',
    permission: 'closings.read',
  },
] as const;

// ADR-027 CRM-1. The customer directory has its own capability; nobody holds
// it until the owner assigns it from the access panel.
const commercialNavigation = [
  { href: '/crm', icon: Users, label: 'Clientes', permission: 'crm.read' },
  {
    href: '/crm/pipeline',
    icon: Columns3,
    label: 'Embudo',
    permission: 'crm.read',
  },
  {
    href: '/crm/follow-ups',
    icon: CalendarClock,
    label: 'Seguimientos',
    permission: 'crm.read',
  },
  {
    href: '/crm/waitlist',
    icon: ListOrdered,
    label: 'Lista de espera',
    permission: 'crm.read',
  },
  {
    href: '/crm/segments',
    icon: ListFilter,
    label: 'Segmentos',
    permission: 'crm.read',
  },
  {
    href: '/crm/analytics',
    icon: ChartLine,
    label: 'Analítica comercial',
    permission: 'crm.read',
  },
] as const;

// FASE 9C. Each entry declares the permission the backend already enforces;
// hiding a link is presentation only.
const insightNavigation = [
  {
    href: '/reports',
    icon: FileText,
    label: 'Reportes',
    permission: 'reports.read',
  },
  {
    href: '/analytics',
    icon: ChartColumn,
    label: 'Análisis',
    permission: 'analytics.read',
  },
] as const;

// La administración se filtra por permiso, no por rol: ADMIN es un rol
// estructural sin permisos implícitos, así que gatear por él mostraría el
// acceso a quien no puede usarlo.
const administrationNavigation = [
  {
    href: '/settings',
    icon: Settings,
    label: 'Configuración',
    permissions: ['users.read'],
  },
  {
    href: '/settings/integrations',
    icon: KeyRound,
    label: 'Integraciones',
    permissions: ['integrations.manage'],
  },
  {
    href: '/settings/marketplace-bot',
    icon: Bot,
    label: 'Bot Marketplace',
    permissions: ['integrations.manage', 'sales.read'],
  },
] as const;

export function AuthenticatedShell({
  children,
}: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const { state } = useAuth();
  // FASE 10A. Declared before the early return below so the hook order stays
  // stable regardless of authentication state.
  const [menuOpen, setMenuOpen] = useState(false);
  if (state.kind !== 'authenticated') return null;

  const canReadInventory = state.session.permissions.includes('inventory.read');
  // Hiding a link is presentation only; the backend authorizes every request.
  const canReadSales = state.session.permissions.includes('sales.read');
  const operationalNavigation = [
    ...(canReadInventory ? inventoryNavigation : []),
    ...(canReadSales ? salesNavigation : []),
  ];
  const controlNavigation = [...countNavigation, ...financesNavigation].filter(
    ({ permission }) =>
      state.session.permissions.includes(permission) ||
      (permission === 'inventory.audit.create' &&
        state.session.permissions.includes('inventory.audit.approve')),
  );
  const visibleCommercialNavigation = commercialNavigation.filter(
    ({ permission }) => state.session.permissions.includes(permission),
  );
  const visibleInsightNavigation = insightNavigation.filter(({ permission }) =>
    state.session.permissions.includes(permission),
  );
  const visibleAdministrationNavigation = administrationNavigation.filter(
    ({ permissions }) =>
      permissions.some((permission) =>
        state.session.permissions.includes(permission),
      ),
  );
  const userInitial =
    Array.from(state.session.displayName.trim())[0]?.toLocaleUpperCase(
      'es-NI',
    ) ?? 'U';

  function navigationLink({
    href,
    icon,
    label,
  }: Readonly<{ href: string; icon: LucideIcon; label: string }>) {
    // The CRM directory owns /crm/customers/*, while the board and the
    // follow-ups are siblings under /crm with their own entries.
    const current =
      pathname === href ||
      (href === '/crm'
        ? pathname.startsWith('/crm/customers/')
        : href !== '/inventory' &&
          href !== '/settings' &&
          pathname.startsWith(`${href}/`));
    return (
      <Link
        aria-current={current ? 'page' : undefined}
        href={href as Route}
        key={href}
      >
        <NavIcon icon={icon} />
        {label}
      </Link>
    );
  }

  return (
    <div className="application-shell">
      <a className="skip-link" href="#main-content">
        Saltar al contenido
      </a>
      <header
        className="application-header"
        // Below the collapse width an open menu turns the header into a panel
        // the size of the visible screen; see globals.css.
        data-menu-open={menuOpen ? 'true' : 'false'}
      >
        <Link className="brand-link" href={'/app' as Route}>
          <span aria-hidden="true" className="brand-mark">
            <Layers3 size={20} />
          </span>
          <span className="brand-name">SGI La Comarca</span>
        </Link>
        <button
          aria-controls="primary-navigation"
          aria-expanded={menuOpen}
          className="nav-toggle"
          onClick={() => {
            setMenuOpen((open) => !open);
          }}
          type="button"
        >
          {menuOpen ? (
            <X aria-hidden="true" size={18} />
          ) : (
            <Menu aria-hidden="true" size={18} />
          )}
          {menuOpen ? 'Cerrar menú' : 'Menú'}
        </button>
        <nav
          aria-label="Navegación principal"
          className="application-nav"
          data-open={menuOpen ? 'true' : 'false'}
          id="primary-navigation"
          // Following a link must not leave the panel covering the page it
          // opened. Handled on the container so every link closes it without
          // an effect that would re-render on each navigation.
          onClick={() => {
            setMenuOpen(false);
          }}
        >
          <Link
            aria-current={pathname === '/app' ? 'page' : undefined}
            href={'/app' as Route}
          >
            <NavIcon icon={House} />
            Inicio
          </Link>
          {operationalNavigation.length > 0 ? (
            <div
              aria-labelledby="operation-navigation"
              className="navigation-group"
              role="group"
            >
              <p id="operation-navigation">Operación</p>
              {operationalNavigation.map(navigationLink)}
            </div>
          ) : null}
          {visibleCommercialNavigation.length > 0 ? (
            <div
              aria-labelledby="commercial-navigation"
              className="navigation-group"
              role="group"
            >
              <p id="commercial-navigation">Comercial</p>
              {visibleCommercialNavigation.map(navigationLink)}
            </div>
          ) : null}
          {controlNavigation.length > 0 ? (
            <div
              aria-labelledby="control-navigation"
              className="navigation-group"
              role="group"
            >
              <p id="control-navigation">Control</p>
              {controlNavigation.map(navigationLink)}
            </div>
          ) : null}
          {visibleInsightNavigation.length > 0 ? (
            <div
              aria-labelledby="insight-navigation"
              className="navigation-group"
              role="group"
            >
              <p id="insight-navigation">Análisis</p>
              {visibleInsightNavigation.map(navigationLink)}
            </div>
          ) : null}
          {visibleAdministrationNavigation.length > 0 ? (
            <div
              aria-labelledby="administration-navigation"
              className="navigation-group"
              role="group"
            >
              <p id="administration-navigation">Administración</p>
              {visibleAdministrationNavigation.map(navigationLink)}
            </div>
          ) : null}
        </nav>
        <div
          className="application-user"
          // Below the collapse width this block lives inside the menu panel,
          // pinned under the scrolling destinations so it stays on screen.
          data-open={menuOpen ? 'true' : 'false'}
        >
          <div
            aria-label={`Sesión activa: ${state.session.displayName}`}
            className="application-user-identity"
          >
            <span aria-hidden="true" className="user-avatar">
              {userInitial}
            </span>
            <span>
              <small>Sesión activa</small>
              <strong>{state.session.displayName}</strong>
            </span>
          </div>
          <ThemeControl userId={state.session.userId} />
          <div className="application-user-actions">
            <Link className="account-link" href={'/account' as Route}>
              Mi cuenta
            </Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <div className="application-content">{children}</div>
    </div>
  );
}
