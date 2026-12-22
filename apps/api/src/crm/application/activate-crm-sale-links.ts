import type { DatabaseClient } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';

export class CrmSaleLinkActivationError extends Error {
  constructor(readonly code: 'CRM_ACTIVATION_PERMISSION_DENIED') {
    super(code);
    this.name = 'CrmSaleLinkActivationError';
  }
}

/**
 * ADR-027 CRM-3. Turns sale links on, once and for good: the instant becomes
 * the floor below which no sale can ever be linked (owner decision of
 * 2026-12-17). Run only by this explicit operator command, never by a
 * migration, startup or request. Without `commit` it only reports.
 */
export async function activateCrmSaleLinks(
  client: DatabaseClient,
  actorIdentifier: string,
  commit = false,
) {
  const permissions = new EffectivePermissionsService(client);
  return client.$transaction(
    async (transaction) => {
      const actor = await transaction.user.findUnique({
        select: { activatedAt: true, id: true, status: true },
        where: { loginIdentifier: actorIdentifier },
      });
      if (
        !actor ||
        actor.status !== 'ACTIVE' ||
        !actor.activatedAt ||
        !(await permissions.hasPermissionUsing(
          transaction,
          actor.id,
          'crm.sales.link',
        ))
      ) {
        throw new CrmSaleLinkActivationError(
          'CRM_ACTIVATION_PERMISSION_DENIED',
        );
      }
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('crm-sale-links-activation', 0))`;
      const existing = await transaction.crmSettings.findUnique({
        select: { saleLinkFrom: true },
        where: { id: 1 },
      });
      if (existing) {
        return {
          alreadyActive: true,
          mode: commit ? 'commit' : 'dry-run',
          saleLinkFrom: existing.saleLinkFrom.toISOString(),
        };
      }
      if (!commit) {
        return { alreadyActive: false, mode: 'dry-run', saleLinkFrom: null };
      }
      // The transaction's own clock, so the floor and the audit agree.
      const rows = await transaction.$queryRaw<{ sale_link_from: Date }[]>`
        INSERT INTO crm_settings (id, sale_link_from, activated_by_user_id)
        VALUES (1, now(), ${actor.id}::uuid)
        RETURNING sale_link_from
      `;
      const saleLinkFrom = rows[0]?.sale_link_from;
      if (!saleLinkFrom) throw new Error('CRM activation returned no row.');
      await transaction.auditLog.create({
        data: {
          action: 'crm.sale_links_activated',
          actorUserId: actor.id,
          afterData: { saleLinkFrom: saleLinkFrom.toISOString() },
          entityType: 'CrmSettings',
          metadata: { source: 'ADR-027' },
        },
      });
      return {
        alreadyActive: false,
        mode: 'commit',
        saleLinkFrom: saleLinkFrom.toISOString(),
      };
    },
    { timeout: 30_000 },
  );
}
