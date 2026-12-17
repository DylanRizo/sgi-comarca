import type { CrmActor } from '@sgi/contracts';
import type { DatabaseClient } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { CrmError } from '../domain/crm.errors.js';
import {
  assertActorPermission,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';

/**
 * Shared CRM access checks. Reads revalidate the actor too, so a caller other
 * than HTTP (an MCP server) cannot skip the route guard. Every amount the CRM
 * shows additionally requires `finances.read` (ADR-027).
 */
export class CrmAccess {
  private readonly permissions: EffectivePermissionsService;

  constructor(private readonly client: DatabaseClient) {
    this.permissions = new EffectivePermissionsService(client);
  }

  async authorize(actor: CrmActor, permission: string): Promise<CrmActor> {
    const normalized = normalizeActor(actor);
    await assertActorPermission(
      this.permissions,
      this.client,
      normalized.userId,
      permission,
    );
    return normalized;
  }

  canSeeMoney(
    userId: string,
    client: Pick<DatabaseClient, '$queryRaw'> | CrmTransaction = this.client,
  ): Promise<boolean> {
    return this.permissions.hasPermissionUsing(client, userId, 'finances.read');
  }

  /** A newly assigned person must be active and activated. */
  async assertActiveUser(
    transaction: CrmTransaction,
    userId: string,
  ): Promise<void> {
    const user = await transaction.user.findUnique({
      select: { activatedAt: true, status: true },
      where: { id: userId },
    });
    if (!user || user.status !== 'ACTIVE' || !user.activatedAt) {
      throw new CrmError('CRM_REFERENCE_INVALID');
    }
  }

  /**
   * Hold the customer against a concurrent archive while new work is
   * attached to it. Archiving takes the same row FOR UPDATE.
   */
  async lockActiveCustomer(
    transaction: Pick<CrmTransaction, '$queryRaw'>,
    customerId: string,
  ): Promise<void> {
    const rows = await transaction.$queryRaw<{ archived_at: Date | null }[]>`
      SELECT archived_at FROM crm_customers WHERE id = ${customerId}::uuid FOR SHARE
    `;
    const row = rows[0];
    if (!row) throw new CrmError('CRM_CUSTOMER_NOT_FOUND');
    if (row.archived_at !== null) throw new CrmError('CRM_CUSTOMER_ARCHIVED');
  }
}
