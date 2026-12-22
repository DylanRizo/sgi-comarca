import type { DatabaseClient } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { foldForSearch } from '../domain/crm-text.js';

/**
 * Proposed pipeline stages (ADR-027, pending decision 3). Prepared only by
 * this explicit operator command, never by a migration, startup or read. One
 * WON and one LOST stage are required for closing opportunities.
 */
export const proposedCrmStages = [
  { code: 'NUEVO', name: 'Nuevo', outcome: 'OPEN', position: 10 },
  { code: 'CONTACTADO', name: 'Contactado', outcome: 'OPEN', position: 20 },
  { code: 'INTERESADO', name: 'Interesado', outcome: 'OPEN', position: 30 },
  { code: 'NEGOCIACION', name: 'Negociación', outcome: 'OPEN', position: 40 },
  { code: 'GANADO', name: 'Ganado', outcome: 'WON', position: 90 },
  { code: 'PERDIDO', name: 'Perdido', outcome: 'LOST', position: 100 },
] as const;

export class CrmStageCatalogError extends Error {
  constructor(
    readonly code: 'CRM_STAGES_PERMISSION_DENIED' | 'CRM_STAGES_CONFLICT',
  ) {
    super(code);
    this.name = 'CrmStageCatalogError';
  }
}

export async function prepareCrmStages(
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
        throw new CrmStageCatalogError('CRM_STAGES_PERMISSION_DENIED');
      }
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('crm-stages-v1', 0))`;
      const existing = await transaction.crmPipelineStage.findMany();
      const missing: (typeof proposedCrmStages)[number][] = [];
      for (const expected of proposedCrmStages) {
        const byCode = existing.find((stage) => stage.code === expected.code);
        // Never reinterpret an existing code or outcome, or duplicate a name
        // prepared under another code.
        const nameConflict = existing.some(
          (stage) =>
            stage.code !== expected.code &&
            foldForSearch(stage.name) === foldForSearch(expected.name),
        );
        if (
          nameConflict ||
          (byCode &&
            (byCode.name !== expected.name ||
              byCode.outcome !== expected.outcome))
        ) {
          throw new CrmStageCatalogError('CRM_STAGES_CONFLICT');
        }
        if (!byCode) missing.push(expected);
      }
      if (commit) {
        for (const stage of missing) {
          const created = await transaction.crmPipelineStage.create({
            data: stage,
          });
          await transaction.auditLog.create({
            data: {
              action: 'crm.stage_prepared',
              actorUserId: actor.id,
              afterData: { ...stage, active: created.active },
              entityId: created.id,
              entityType: 'CrmPipelineStage',
              metadata: { catalogVersion: 1, source: 'ADR-027' },
            },
          });
        }
      }
      return {
        created: commit ? missing.length : 0,
        mode: commit ? 'commit' : 'dry-run',
        planned: missing.map((stage) => stage.code),
        unchanged: proposedCrmStages.length - missing.length,
      };
    },
    { timeout: 30_000 },
  );
}
