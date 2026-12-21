export const bootstrapRoles = [
  {
    code: 'ADMIN',
    name: 'Administración',
    description: 'Rol estructural sin permisos implícitos en FASE 3A.',
  },
  {
    code: 'PARTNER',
    name: 'Socio',
    description: 'Rol estructural sin permisos implícitos en FASE 3A.',
  },
  {
    code: 'INVENTORY_MANAGER',
    name: 'Gestión de inventario',
    description: 'Capacidades explícitas de inventario.',
  },
  {
    code: 'SALES',
    name: 'Ventas',
    description: 'Capacidades explícitas de ventas.',
  },
  {
    code: 'FINANCE',
    name: 'Finanzas',
    description: 'Capacidades explícitas de finanzas y cierres.',
  },
  {
    code: 'READ_ONLY',
    name: 'Solo lectura',
    description: 'Rol estructural vacío en FASE 3A.',
  },
] as const;

export const bootstrapPermissions = [
  {
    code: 'products.specifications.manage',
    description:
      'Editar medidas, materiales y carpeta de fotos de los productos.',
  },
  {
    code: 'products.manage',
    description: 'Crear y editar fichas de productos y categorías.',
  },
  {
    code: 'stock-receipts.create',
    description: 'Registrar entradas de mercancía.',
  },
  {
    code: 'inventory.valuation.manage',
    description: 'Completar costos y precios por bodega.',
  },
  {
    code: 'integrations.manage',
    description:
      'Crear y revocar llaves de integración de solo lectura para programas externos.',
  },
  {
    code: 'users.read',
    description:
      'Consultar el directorio de usuarios, sus roles y permisos efectivos.',
  },
  {
    code: 'users.roles.manage',
    description:
      'Asignar roles y excepciones de permisos a otras personas usuarias.',
  },
  {
    code: 'users.invitations.create',
    description: 'Crear invitaciones de activación para usuarios.',
  },
  {
    code: 'users.credentials.revoke',
    description: 'Revocar credenciales de usuarios.',
  },
  {
    code: 'users.sessions.revoke',
    description: 'Revocar sesiones de usuarios.',
  },
  {
    code: 'users.status.manage',
    description: 'Administrar el estado de usuarios.',
  },
  {
    code: 'finances.read',
    description: 'Consultar información financiera autorizada.',
  },
  {
    code: 'finances.manual.create',
    description: 'Registrar movimientos financieros manuales.',
  },
  {
    code: 'treasury.read',
    description: 'Consultar saldos, movimientos y ajustes de Tesorería.',
  },
  {
    code: 'treasury.manage',
    description: 'Configurar cuentas y registrar operaciones de Tesorería.',
  },
  {
    code: 'treasury.adjustments.approve',
    description: 'Aprobar ajustes de Tesorería de otras personas y cuentas.',
  },
  {
    code: 'closings.read',
    description: 'Consultar cierres diarios.',
  },
  {
    code: 'closings.create',
    description: 'Crear cierres diarios.',
  },
  {
    code: 'closings.reopen',
    description: 'Reabrir cierres diarios con auditoría.',
  },
  {
    code: 'inventory.adjust',
    description: 'Realizar ajustes de inventario.',
  },
  {
    code: 'inventory.read',
    description:
      'Consultar productos, unidades, almacenes, balances y valoraciones de inventario.',
  },
  {
    code: 'sales.cancel',
    description: 'Cancelar ventas elegibles.',
  },
  {
    code: 'sales.create',
    description: 'Crear ventas.',
  },
  {
    code: 'sales.read',
    description: 'Consultar ventas autorizadas.',
  },
  {
    code: 'sales.record_payment',
    description: 'Registrar el pago total de ventas completadas.',
  },
  {
    code: 'sales.confirm_in_transit',
    description: 'Confirmar ventas en tránsito.',
  },
  {
    code: 'transfers.create',
    description: 'Crear transferencias; sin grants en FASE 3A.',
  },
  {
    code: 'inventory.audit.create',
    description: 'Crear sesiones de auditoría física y capturar conteos.',
  },
  {
    code: 'inventory.audit.approve',
    description:
      'Aprobar sesiones de auditoría física y generar sus ajustes vinculados.',
  },
  {
    code: 'reports.read',
    description: 'Consultar reportes operativos y exportarlos.',
  },
  {
    code: 'analytics.read',
    description:
      'Consultar KPIs operativos; los KPIs monetarios exigen además finances.read.',
  },
  // ADR-027 CRM-1. Declared without any role or direct grant: the owner assigns
  // them from the access panel (ADR-020) after their own gate.
  {
    code: 'crm.read',
    description:
      'Consultar el directorio de clientes y prospectos del CRM y sus contactos.',
  },
  {
    code: 'crm.manage',
    description:
      'Crear, editar, archivar y restaurar fichas de clientes y prospectos del CRM.',
  },
  // ADR-027 CRM-4. Also declared without grants: exporting takes personal data
  // out of the SGI, so it is assigned on its own.
  {
    code: 'crm.export',
    description:
      'Exportar a CSV las fichas de un segmento del CRM, con sus contactos primarios; cada exportación queda auditada.',
  },
  // ADR-027 CRM-3. Also declared without grants.
  {
    code: 'crm.sales.link',
    description:
      'Vincular ventas nuevas a un cliente del CRM y revocar esos vínculos; activar el vínculo.',
  },
] as const;

export const bootstrapUsers = [
  { loginIdentifier: 'dylan', displayName: 'Dylan' },
  { loginIdentifier: 'samantha', displayName: 'Samantha' },
  { loginIdentifier: 'jean', displayName: 'Jean' },
  { loginIdentifier: 'luden', displayName: 'Luden' },
] as const;

export const bootstrapWarehouses = [
  { code: 'CASA_DYLAN', name: 'Casa Dylan' },
  { code: 'CASA_LUDEN', name: 'Casa Luden' },
  { code: 'CASA_JEAN', name: 'Casa Jean' },
] as const;

export const bootstrapUserRoles = [
  { loginIdentifier: 'dylan', roleCode: 'ADMIN' },
  { loginIdentifier: 'dylan', roleCode: 'FINANCE' },
  { loginIdentifier: 'samantha', roleCode: 'FINANCE' },
  { loginIdentifier: 'dylan', roleCode: 'INVENTORY_MANAGER' },
  { loginIdentifier: 'samantha', roleCode: 'INVENTORY_MANAGER' },
  { loginIdentifier: 'jean', roleCode: 'INVENTORY_MANAGER' },
  { loginIdentifier: 'luden', roleCode: 'INVENTORY_MANAGER' },
  { loginIdentifier: 'dylan', roleCode: 'SALES' },
  { loginIdentifier: 'samantha', roleCode: 'SALES' },
  { loginIdentifier: 'jean', roleCode: 'SALES' },
  { loginIdentifier: 'luden', roleCode: 'SALES' },
] as const;

export const bootstrapRolePermissions = [
  { roleCode: 'ADMIN', permissionCode: 'products.specifications.manage' },
  { roleCode: 'INVENTORY_MANAGER', permissionCode: 'products.manage' },
  { roleCode: 'INVENTORY_MANAGER', permissionCode: 'stock-receipts.create' },
  { roleCode: 'FINANCE', permissionCode: 'inventory.valuation.manage' },
  {
    roleCode: 'ADMIN',
    permissionCode: 'users.invitations.create',
  },
  {
    roleCode: 'ADMIN',
    permissionCode: 'users.credentials.revoke',
  },
  { roleCode: 'ADMIN', permissionCode: 'users.sessions.revoke' },
  { roleCode: 'ADMIN', permissionCode: 'users.status.manage' },
  { roleCode: 'ADMIN', permissionCode: 'users.read' },
  { roleCode: 'ADMIN', permissionCode: 'users.roles.manage' },
  { roleCode: 'ADMIN', permissionCode: 'integrations.manage' },
  { roleCode: 'FINANCE', permissionCode: 'finances.read' },
  { roleCode: 'FINANCE', permissionCode: 'treasury.read' },
  { roleCode: 'FINANCE', permissionCode: 'treasury.manage' },
  { roleCode: 'FINANCE', permissionCode: 'finances.manual.create' },
  { roleCode: 'FINANCE', permissionCode: 'closings.read' },
  { roleCode: 'FINANCE', permissionCode: 'closings.create' },
  { roleCode: 'FINANCE', permissionCode: 'closings.reopen' },
  {
    roleCode: 'INVENTORY_MANAGER',
    permissionCode: 'inventory.adjust',
  },
  {
    roleCode: 'INVENTORY_MANAGER',
    permissionCode: 'inventory.read',
  },
  {
    roleCode: 'INVENTORY_MANAGER',
    permissionCode: 'transfers.create',
  },
  {
    roleCode: 'INVENTORY_MANAGER',
    permissionCode: 'inventory.audit.create',
  },
  { roleCode: 'INVENTORY_MANAGER', permissionCode: 'reports.read' },
  { roleCode: 'INVENTORY_MANAGER', permissionCode: 'analytics.read' },
  { roleCode: 'SALES', permissionCode: 'reports.read' },
  { roleCode: 'SALES', permissionCode: 'analytics.read' },
  { roleCode: 'SALES', permissionCode: 'sales.create' },
  { roleCode: 'SALES', permissionCode: 'sales.read' },
  { roleCode: 'SALES', permissionCode: 'sales.record_payment' },
  {
    roleCode: 'SALES',
    permissionCode: 'sales.confirm_in_transit',
  },
] as const;

/**
 * Direct grants carry only what no role provides. Approving a physical count
 * writes stock through the FASE 5C adjustment path, so it stays the sole
 * admin's capability: whoever counts a warehouse cannot also approve their own
 * count into the ledger.
 */
export const bootstrapUserPermissions = [
  { loginIdentifier: 'dylan', permissionCode: 'sales.cancel' },
  { loginIdentifier: 'dylan', permissionCode: 'inventory.audit.approve' },
  {
    loginIdentifier: 'luden',
    permissionCode: 'products.specifications.manage',
  },
] as const;

export const administratorRoleCode = 'ADMIN';

/**
 * Permissions that only the holder of the ADMIN role may receive as a direct
 * GRANT (ADR-020). `sales.cancel` and `inventory.audit.approve` keep DEC-021
 * and the count/approve separation; the rest are the ADMIN role's administrative
 * permissions, because handing them out one by one would build a second
 * administrator piecemeal. Once a database is in use the panel owns who holds
 * what, so bootstrap enforces this invariant instead of the per-person list.
 * ADR-023's products.specifications.manage is a delegable catalog capability,
 * not an administrator-only permission, even though ADMIN also receives it.
 */
export const administratorOnlyPermissionCodes = [
  'inventory.audit.approve',
  'integrations.manage',
  'sales.cancel',
  'users.credentials.revoke',
  'users.invitations.create',
  'users.read',
  'users.roles.manage',
  'users.sessions.revoke',
  'users.status.manage',
] as const;

export function grantKey(left: string, right: string): string {
  return left + ':' + right;
}
