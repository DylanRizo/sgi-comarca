import { crmCommandChannels, type CrmActor } from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import {
  idempotencyKeyPattern,
  sha256,
} from '../../finances/finance-request.canonical.js';
import { requireUuid } from '../domain/crm-customer-input.js';
import { CrmError } from '../domain/crm.errors.js';

export type CrmTransaction = Prisma.TransactionClient;

/** Identifiers and versions only: never personal data. */
export type CrmCommandResult = Record<string, string | number | null>;

export interface CrmAuditEntry {
  action: string;
  entityType: string;
  entityId: string;
  /** Field names, counts and identifiers only: never personal values. */
  metadata: Record<string, Prisma.InputJsonValue | null>;
}

export interface CrmCommandOutcome {
  result: CrmCommandResult;
  /** Null when the command changed nothing, so nothing is audited. */
  audit: CrmAuditEntry | null;
}

export interface CrmCommandSpec {
  operation: string;
  permission: string;
  /** Normalized request: its canonical hash decides replay or conflict. */
  request: unknown;
  execute(transaction: CrmTransaction, now: Date): Promise<CrmCommandOutcome>;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonical(entry)]),
    );
  }
  return value;
}

export function crmRequestHash(operation: string, request: unknown): string {
  return sha256(JSON.stringify([operation, canonical(request)]));
}

function transactionConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if ('code' in error && ['P2002', 'P2034'].includes(String(error.code))) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return ['40001', '40P01', '55P03'].some((code) => message.includes(code));
}

/**
 * Runs every CRM command the same way, whoever calls it (web or MCP): one
 * transaction that revalidates the actor and permission, claims the
 * actor-scoped idempotency key, performs the change, and records both the
 * command and its audit event. A repeated key with the same normalized request
 * returns the stored result; with a different one it is refused.
 */
export class CrmCommandRunner {
  private readonly permissions: EffectivePermissionsService;

  constructor(private readonly client: DatabaseClient) {
    this.permissions = new EffectivePermissionsService(client);
  }

  async run(
    actor: CrmActor,
    idempotencyKey: string | undefined,
    spec: CrmCommandSpec,
  ): Promise<CrmCommandResult> {
    const { userId, via } = normalizeActor(actor);
    if (idempotencyKey === undefined || idempotencyKey === '') {
      throw new CrmError('CRM_IDEMPOTENCY_KEY_REQUIRED');
    }
    if (!idempotencyKeyPattern.test(idempotencyKey)) {
      throw new CrmError('CRM_IDEMPOTENCY_KEY_INVALID');
    }
    const keyHash = sha256(idempotencyKey);
    const requestHash = crmRequestHash(spec.operation, spec.request);
    try {
      return await this.client.$transaction(
        async (transaction) => {
          const scope = `crm:${spec.operation}:${userId}:${keyHash}`;
          await transaction.$executeRaw`
            SELECT pg_advisory_xact_lock(hashtextextended(${scope}, 0))
          `;
          await assertActorPermission(
            this.permissions,
            transaction,
            userId,
            spec.permission,
          );
          const previous = await transaction.crmCommand.findUnique({
            select: { requestHash: true, result: true },
            where: {
              actorUserId_operation_keyHash: {
                actorUserId: userId,
                keyHash,
                operation: spec.operation,
              },
            },
          });
          if (previous) {
            if (previous.requestHash !== requestHash) {
              throw new CrmError('CRM_IDEMPOTENCY_KEY_REUSED');
            }
            return previous.result as CrmCommandResult;
          }
          const outcome = await spec.execute(transaction, new Date());
          await transaction.crmCommand.create({
            data: {
              actorUserId: userId,
              keyHash,
              operation: spec.operation,
              requestHash,
              result: outcome.result,
            },
          });
          if (outcome.audit) {
            await transaction.auditLog.create({
              data: {
                action: outcome.audit.action,
                actorUserId: userId,
                entityId: outcome.audit.entityId,
                entityType: outcome.audit.entityType,
                metadata: { ...outcome.audit.metadata, via },
              },
            });
          }
          return outcome.result;
        },
        { isolationLevel: 'ReadCommitted', timeout: 15_000 },
      );
    } catch (error) {
      if (error instanceof CrmError) throw error;
      if (transactionConflict(error)) {
        throw new CrmError('CRM_CONCURRENCY_CONFLICT');
      }
      throw error;
    }
  }
}

/** Callers other than HTTP build the actor themselves; never trust its shape. */
export function normalizeActor(actor: CrmActor): CrmActor {
  if (
    typeof actor !== 'object' ||
    actor === null ||
    !crmCommandChannels.includes(actor.via)
  ) {
    throw new CrmError('CRM_REQUEST_INVALID');
  }
  return { userId: requireUuid(actor.userId), via: actor.via };
}

/** An active, activated user holding the permission now (DENY prevails). */
export async function assertActorPermission(
  permissions: EffectivePermissionsService,
  client: Pick<DatabaseClient, '$queryRaw' | 'user'> | CrmTransaction,
  userId: string,
  permission: string,
): Promise<void> {
  const actor = await client.user.findUnique({
    select: { activatedAt: true, status: true },
    where: { id: userId },
  });
  if (
    !actor ||
    actor.status !== 'ACTIVE' ||
    !actor.activatedAt ||
    !(await permissions.hasPermissionUsing(client, userId, permission))
  ) {
    throw new CrmError('CRM_PERMISSION_DENIED');
  }
}
