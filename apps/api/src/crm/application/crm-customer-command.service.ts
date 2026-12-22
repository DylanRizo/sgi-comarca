import type {
  ArchiveCrmCustomerRequest,
  CreateCrmCustomerRequest,
  CrmActor,
  CrmContactKind,
  CrmCustomerDetail,
  CrmDuplicateCandidate,
  RestoreCrmCustomerRequest,
  UpdateCrmCustomerRequest,
} from '@sgi/contracts';
import type { DatabaseClient } from '@sgi/database';

import {
  normalizeArchiveReason,
  normalizeCreate,
  normalizeUpdate,
  positiveVersion,
  requireUuid,
  type NormalizedContactPoint,
  type NormalizedCustomerFields,
} from '../domain/crm-customer-input.js';
import { buildSearchText, duplicateGroup } from '../domain/crm-text.js';
import { CrmError } from '../domain/crm.errors.js';
import {
  CrmCommandRunner,
  normalizeActor,
  type CrmTransaction,
} from './crm-command-runner.js';
import { CrmCustomerReadService } from './crm-customer-read.service.js';

const manage = 'crm.manage';

interface LockedCustomer {
  id: string;
  version: number;
  archived_at: Date | null;
}

const groupKinds: Record<string, readonly CrmContactKind[]> = {
  PHONE: ['PHONE', 'WHATSAPP'],
};

function kindsFor(kind: CrmContactKind): readonly CrmContactKind[] {
  return groupKinds[duplicateGroup(kind)] ?? [kind];
}

/** Request shape hashed for idempotency: the normalized intent, no flags. */
function contactIntent(points: readonly NormalizedContactPoint[]) {
  return points.map(
    ({ id, kind, label, isPrimary, normalizedValue, value }) => ({
      id,
      isPrimary,
      kind,
      label,
      normalizedValue,
      value,
    }),
  );
}

export class CrmCustomerCommandService {
  private readonly runner: CrmCommandRunner;
  private readonly reads: CrmCustomerReadService;

  constructor(private readonly client: DatabaseClient) {
    this.runner = new CrmCommandRunner(client);
    this.reads = new CrmCustomerReadService(client);
  }

  async create(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    input: CreateCrmCustomerRequest,
  ): Promise<CrmCustomerDetail> {
    const who = normalizeActor(actor);
    const normalized = normalizeCreate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.customer.create',
      permission: manage,
      request: {
        ...normalized.fields,
        contactPoints: contactIntent(normalized.contactPoints),
      },
      execute: async (transaction) => {
        await this.assertReferences(transaction, normalized.fields, null);
        await this.assertNoDuplicates(
          transaction,
          null,
          normalized.contactPoints,
          normalized.acknowledgeDuplicates,
        );
        const { fields, contactPoints } = normalized;
        const customer = await transaction.crmCustomer.create({
          data: {
            ...fields,
            createdByUserId: who.userId,
            searchText: buildSearchText(
              fields.displayName,
              fields.locality,
              contactPoints,
            ),
          },
          select: { id: true, version: true },
        });
        if (contactPoints.length > 0) {
          await transaction.crmContactPoint.createMany({
            data: contactPoints.map((point) => ({
              createdByUserId: who.userId,
              customerId: customer.id,
              isPrimary: point.isPrimary,
              kind: point.kind,
              label: point.label,
              normalizedValue: point.normalizedValue,
              value: point.value,
            })),
          });
        }
        return {
          result: { customerId: customer.id, version: customer.version },
          audit: {
            action: 'crm.customer.created',
            entityId: customer.id,
            entityType: 'CrmCustomer',
            metadata: {
              contactPointCount: contactPoints.length,
              duplicatesAcknowledged: normalized.acknowledgeDuplicates,
              hasOwner: fields.ownerUserId !== null,
              hasSourceChannel: fields.sourceChannelId !== null,
              kind: fields.kind,
            },
          },
        };
      },
    });
    return this.reads.detail(String(result.customerId));
  }

  async update(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    customerId: string,
    input: UpdateCrmCustomerRequest,
  ): Promise<CrmCustomerDetail> {
    const who = normalizeActor(actor);
    const id = requireUuid(customerId);
    const normalized = normalizeUpdate(input);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.customer.update',
      permission: manage,
      request: {
        changes: normalized.changes,
        contactPoints:
          normalized.contactPoints === null
            ? null
            : contactIntent(normalized.contactPoints),
        customerId: id,
        expectedVersion: normalized.expectedVersion,
      },
      execute: async (transaction, now) => {
        const locked = await this.lock(transaction, id);
        if (locked.archived_at !== null) {
          throw new CrmError('CRM_CUSTOMER_ARCHIVED');
        }
        if (locked.version !== normalized.expectedVersion) {
          throw new CrmError('CRM_STALE_UPDATE');
        }
        const current = await transaction.crmCustomer.findUniqueOrThrow({
          select: {
            displayName: true,
            kind: true,
            locality: true,
            notes: true,
            ownerUserId: true,
            sourceChannelId: true,
            contactPoints: {
              select: {
                id: true,
                isPrimary: true,
                kind: true,
                label: true,
                normalizedValue: true,
                value: true,
              },
              where: { removedAt: null },
            },
          },
          where: { id },
        });
        const changedFields = (
          Object.keys(normalized.changes) as (keyof NormalizedCustomerFields)[]
        ).filter((field) => normalized.changes[field] !== current[field]);
        const changes = Object.fromEntries(
          changedFields.map((field) => [field, normalized.changes[field]]),
        ) as Partial<NormalizedCustomerFields>;
        await this.assertReferences(transaction, changes, current);

        const contactChanges =
          normalized.contactPoints === null
            ? { added: 0, removed: 0, relabeled: 0 }
            : await this.replaceContacts(
                transaction,
                who.userId,
                id,
                current.contactPoints,
                normalized.contactPoints,
                normalized.acknowledgeDuplicates,
                now,
              );
        const contactsChanged =
          contactChanges.added +
            contactChanges.removed +
            contactChanges.relabeled >
          0;
        if (changedFields.length === 0 && !contactsChanged) {
          return {
            result: { customerId: id, version: locked.version },
            audit: null,
          };
        }
        const contacts = await transaction.crmContactPoint.findMany({
          select: { normalizedValue: true, value: true },
          where: { customerId: id, removedAt: null },
        });
        const merged = { ...current, ...changes };
        const updated = await transaction.crmCustomer.update({
          data: {
            ...changes,
            searchText: buildSearchText(
              merged.displayName,
              merged.locality,
              contacts,
            ),
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          result: { customerId: id, version: updated.version },
          audit: {
            action: 'crm.customer.updated',
            entityId: id,
            entityType: 'CrmCustomer',
            metadata: {
              changedFields,
              contactPointsAdded: contactChanges.added,
              contactPointsRelabeled: contactChanges.relabeled,
              contactPointsRemoved: contactChanges.removed,
              duplicatesAcknowledged: normalized.acknowledgeDuplicates,
              version: updated.version,
            },
          },
        };
      },
    });
    return this.reads.detail(String(result.customerId));
  }

  async archive(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    customerId: string,
    input: ArchiveCrmCustomerRequest,
  ): Promise<CrmCustomerDetail> {
    const who = normalizeActor(actor);
    const id = requireUuid(customerId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const reason = normalizeArchiveReason(input?.reason);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.customer.archive',
      permission: manage,
      request: { customerId: id, expectedVersion, reason },
      execute: async (transaction, now) => {
        const locked = await this.lock(transaction, id);
        if (locked.archived_at !== null) {
          throw new CrmError('CRM_CUSTOMER_ARCHIVED');
        }
        if (locked.version !== expectedVersion) {
          throw new CrmError('CRM_STALE_UPDATE');
        }
        // Open commercial work would be orphaned on an archived record; it is
        // closed or cancelled first (ADR-027 CRM-2, and CRM-3 for interests
        // and waitlist places).
        const [openOpportunities, pendingFollowUps, openInterests] =
          await Promise.all([
            transaction.crmOpportunity.count({
              where: { customerId: id, status: 'OPEN' },
            }),
            transaction.crmFollowUp.count({
              where: { customerId: id, status: 'PENDING' },
            }),
            transaction.crmProductInterest.count({
              where: { customerId: id, status: { in: ['ACTIVE', 'NOTIFIED'] } },
            }),
          ]);
        if (openOpportunities + pendingFollowUps + openInterests > 0) {
          throw new CrmError('CRM_CUSTOMER_HAS_OPEN_WORK');
        }
        const updated = await transaction.crmCustomer.update({
          data: {
            archiveReason: reason,
            archivedAt: now,
            archivedByUserId: who.userId,
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          result: { customerId: id, version: updated.version },
          audit: {
            action: 'crm.customer.archived',
            entityId: id,
            entityType: 'CrmCustomer',
            metadata: { version: updated.version },
          },
        };
      },
    });
    return this.reads.detail(String(result.customerId));
  }

  async restore(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    customerId: string,
    input: RestoreCrmCustomerRequest,
  ): Promise<CrmCustomerDetail> {
    const who = normalizeActor(actor);
    const id = requireUuid(customerId);
    const expectedVersion = positiveVersion(input?.expectedVersion);
    const result = await this.runner.run(who, idempotencyKey, {
      operation: 'crm.customer.restore',
      permission: manage,
      request: { customerId: id, expectedVersion },
      execute: async (transaction) => {
        const locked = await this.lock(transaction, id);
        if (locked.archived_at === null) {
          throw new CrmError('CRM_CUSTOMER_NOT_ARCHIVED');
        }
        if (locked.version !== expectedVersion) {
          throw new CrmError('CRM_STALE_UPDATE');
        }
        const updated = await transaction.crmCustomer.update({
          data: {
            archiveReason: null,
            archivedAt: null,
            archivedByUserId: null,
            version: { increment: 1 },
          },
          select: { version: true },
          where: { id },
        });
        return {
          result: { customerId: id, version: updated.version },
          audit: {
            action: 'crm.customer.restored',
            entityId: id,
            entityType: 'CrmCustomer',
            metadata: { version: updated.version },
          },
        };
      },
    });
    return this.reads.detail(String(result.customerId));
  }

  private async lock(
    transaction: CrmTransaction,
    id: string,
  ): Promise<LockedCustomer> {
    const rows = await transaction.$queryRaw<LockedCustomer[]>`
      SELECT id, version, archived_at
      FROM crm_customers
      WHERE id = ${id}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw new CrmError('CRM_CUSTOMER_NOT_FOUND');
    return row;
  }

  /**
   * A newly chosen owner must be an active person and a newly chosen channel an
   * active catalog entry. Values left unchanged are kept even if their user or
   * channel has since been deactivated.
   */
  private async assertReferences(
    transaction: CrmTransaction,
    fields: Partial<NormalizedCustomerFields>,
    current: Partial<NormalizedCustomerFields> | null,
  ): Promise<void> {
    if (fields.ownerUserId && fields.ownerUserId !== current?.ownerUserId) {
      const owner = await transaction.user.findUnique({
        select: { activatedAt: true, status: true },
        where: { id: fields.ownerUserId },
      });
      if (!owner || owner.status !== 'ACTIVE' || !owner.activatedAt) {
        throw new CrmError('CRM_REFERENCE_INVALID');
      }
    }
    if (
      fields.sourceChannelId &&
      fields.sourceChannelId !== current?.sourceChannelId
    ) {
      const channel = await transaction.crmChannel.findUnique({
        select: { active: true },
        where: { id: fields.sourceChannelId },
      });
      if (!channel?.active) throw new CrmError('CRM_REFERENCE_INVALID');
    }
  }

  /**
   * Warn, never block silently: two people may share a phone, so a matching
   * contact value is reported and the caller decides. Only values new to this
   * record are checked.
   */
  private async assertNoDuplicates(
    transaction: CrmTransaction,
    customerId: string | null,
    points: readonly NormalizedContactPoint[],
    acknowledged: boolean,
  ): Promise<void> {
    if (points.length === 0 || acknowledged) return;
    const matches = await transaction.crmContactPoint.findMany({
      select: {
        kind: true,
        customer: {
          select: {
            id: true,
            customerNumber: true,
            displayName: true,
            archivedAt: true,
          },
        },
      },
      where: {
        OR: points.map((point) => ({
          kind: { in: [...kindsFor(point.kind)] },
          normalizedValue: point.normalizedValue,
        })),
        removedAt: null,
        ...(customerId ? { customerId: { not: customerId } } : {}),
      },
    });
    if (matches.length === 0) return;
    const candidates = new Map<string, CrmDuplicateCandidate>();
    for (const match of matches) {
      const existing = candidates.get(match.customer.id);
      const kinds = new Set(existing?.matchedKinds ?? []);
      kinds.add(match.kind);
      candidates.set(match.customer.id, {
        archived: match.customer.archivedAt !== null,
        customerNumber: match.customer.customerNumber,
        displayName: match.customer.displayName,
        id: match.customer.id,
        matchedKinds: [...kinds].sort(),
      });
    }
    throw new CrmError(
      'CRM_POSSIBLE_DUPLICATE',
      [...candidates.values()].sort((left, right) =>
        left.customerNumber.localeCompare(right.customerNumber),
      ),
    );
  }

  /**
   * Make the active contact set equal the requested one. Kept points may change
   * label or primary flag only; a different value is a new point, and a point
   * left out is removed rather than deleted.
   */
  private async replaceContacts(
    transaction: CrmTransaction,
    actorUserId: string,
    customerId: string,
    current: readonly {
      id: string;
      isPrimary: boolean;
      kind: CrmContactKind;
      label: string | null;
      normalizedValue: string;
    }[],
    requestedPoints: readonly NormalizedContactPoint[],
    acknowledged: boolean,
    now: Date,
  ): Promise<{ added: number; removed: number; relabeled: number }> {
    let requested = requestedPoints;
    const byId = new Map(current.map((point) => [point.id, point]));
    const referenced = new Set(
      requested.flatMap((point) => (point.id === null ? [] : [point.id])),
    );
    // Re-entering a value that is already active (even formatted differently)
    // keeps the existing point instead of removing and re-adding it.
    requested = requested.map((point) => {
      if (point.id !== null) return point;
      const same = current.find(
        (old) =>
          !referenced.has(old.id) &&
          old.kind === point.kind &&
          old.normalizedValue === point.normalizedValue,
      );
      if (!same) return point;
      referenced.add(same.id);
      return { ...point, id: same.id };
    });
    for (const point of requested) {
      if (point.id === null) continue;
      const existing = byId.get(point.id);
      if (!existing) throw new CrmError('CRM_REFERENCE_INVALID');
      if (
        existing.kind !== point.kind ||
        existing.normalizedValue !== point.normalizedValue
      ) {
        throw new CrmError('CRM_CONTACT_POINT_IMMUTABLE');
      }
    }
    const keptIds = new Set(
      requested.flatMap((point) => (point.id === null ? [] : [point.id])),
    );
    const removed = current.filter((point) => !keptIds.has(point.id));
    const added = requested.filter((point) => point.id === null);
    await this.assertNoDuplicates(transaction, customerId, added, acknowledged);

    if (removed.length > 0) {
      await transaction.crmContactPoint.updateMany({
        data: {
          isPrimary: false,
          removedAt: now,
          removedByUserId: actorUserId,
        },
        where: { id: { in: removed.map((point) => point.id) } },
      });
    }
    // Clear primaries before setting new ones: the partial unique index allows
    // one active primary per kind at every statement.
    const kept = requested.filter((point) => point.id !== null);
    const changedKept = kept.filter((point) => {
      const existing = byId.get(point.id ?? '');
      return (
        existing !== undefined &&
        (existing.isPrimary !== point.isPrimary ||
          existing.label !== point.label)
      );
    });
    const demoted = changedKept.filter(
      (point) => byId.get(point.id ?? '')?.isPrimary && !point.isPrimary,
    );
    if (demoted.length > 0) {
      await transaction.crmContactPoint.updateMany({
        data: { isPrimary: false },
        where: { id: { in: demoted.map((point) => point.id ?? '') } },
      });
    }
    for (const point of changedKept) {
      await transaction.crmContactPoint.update({
        data: { isPrimary: point.isPrimary, label: point.label },
        where: { id: point.id ?? '' },
      });
    }
    if (added.length > 0) {
      await transaction.crmContactPoint.createMany({
        data: added.map((point) => ({
          createdByUserId: actorUserId,
          customerId,
          isPrimary: point.isPrimary,
          kind: point.kind,
          label: point.label,
          normalizedValue: point.normalizedValue,
          value: point.value,
        })),
      });
    }
    return {
      added: added.length,
      relabeled: changedKept.length,
      removed: removed.length,
    };
  }
}
