import type { DatabaseClient } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { foldForSearch } from '../domain/crm-text.js';

/**
 * Proposed origin channels (ADR-027, pending decision 3): the same options the
 * sales form already offers, so the CRM and the sale speak one vocabulary.
 * Prepared only by this explicit operator command, never by a migration,
 * startup or read.
 */
export const proposedCrmChannels = [
  { code: 'FACEBOOK_MARKETPLACE', name: 'Facebook Marketplace', position: 10 },
  { code: 'WHATSAPP', name: 'WhatsApp', position: 20 },
  { code: 'INSTAGRAM', name: 'Instagram', position: 30 },
  { code: 'TIKTOK', name: 'TikTok', position: 40 },
  { code: 'PRESENCIAL', name: 'Presencial/Local', position: 50 },
  { code: 'REFERIDO', name: 'Referido', position: 60 },
  { code: 'OTRO', name: 'Otro', position: 90 },
] as const;

export class CrmChannelCatalogError extends Error {
  constructor(
    readonly code: 'CRM_CHANNELS_PERMISSION_DENIED' | 'CRM_CHANNELS_CONFLICT',
  ) {
    super(code);
    this.name = 'CrmChannelCatalogError';
  }
}

export async function prepareCrmChannels(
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
          'crm.manage',
        ))
      ) {
        throw new CrmChannelCatalogError('CRM_CHANNELS_PERMISSION_DENIED');
      }
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('crm-channels-v1', 0))`;
      const existing = await transaction.crmChannel.findMany();
      const missing: (typeof proposedCrmChannels)[number][] = [];
      for (const expected of proposedCrmChannels) {
        const byCode = existing.find(
          (channel) => channel.code === expected.code,
        );
        // Never reinterpret an existing code or duplicate a name prepared
        // under another code.
        const nameConflict = existing.some(
          (channel) =>
            channel.code !== expected.code &&
            foldForSearch(channel.name) === foldForSearch(expected.name),
        );
        if (nameConflict || (byCode && byCode.name !== expected.name)) {
          throw new CrmChannelCatalogError('CRM_CHANNELS_CONFLICT');
        }
        if (!byCode) missing.push(expected);
      }
      if (commit) {
        for (const channel of missing) {
          const created = await transaction.crmChannel.create({
            data: channel,
          });
          await transaction.auditLog.create({
            data: {
              action: 'crm.channel_prepared',
              actorUserId: actor.id,
              afterData: { ...channel, active: created.active },
              entityId: created.id,
              entityType: 'CrmChannel',
              metadata: { catalogVersion: 1, source: 'ADR-027' },
            },
          });
        }
      }
      return {
        created: commit ? missing.length : 0,
        mode: commit ? 'commit' : 'dry-run',
        planned: missing.map((channel) => channel.code),
        unchanged: proposedCrmChannels.length - missing.length,
      };
    },
    { timeout: 30_000 },
  );
}
