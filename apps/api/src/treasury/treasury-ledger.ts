import type { DatabaseClient, Prisma } from '@sgi/database';
import type { TreasuryEventKind } from '@sgi/contracts';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

import { EffectivePermissionsService } from '../auth/application/effective-permissions.service.js';
import type { WriteContext } from '../common/write-context.js';
import { idempotencyKeyPattern, sha256 } from '../finances/finance-request.canonical.js';
import { invalid, moneyValue, parseAmount } from './treasury-values.js';

export type TreasuryTx = Prisma.TransactionClient;
export type TreasuryPocket = Prisma.TreasuryPocketGetPayload<{ include: { account: true } }>;

export interface Posting {
  pocketId: string;
  amount: bigint;
  bookNio?: bigint;
}

export interface EventDraft {
  kind: TreasuryEventKind;
  occurredAt: Date;
  note: string;
  closingId?: string;
  financialEntryId?: string;
  salePaymentId?: string;
  sourceEventId?: string;
  categoryId?: string;
  referenceRate?: string;
  resultNio?: string;
  exchangeDifferenceNio?: string;
  adjustmentPocketId?: string;
  adjustmentAmount?: string;
  postings?: Posting[];
}

function normalizeRequest(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeRequest);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, normalizeRequest(entry)]),
    );
  }
  return value;
}

/** One business ledger and a small pilot: every command takes the same lock. */
export async function lockTreasury(transaction: TreasuryTx): Promise<void> {
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('sgi.treasury.t1', 0))`;
}

export class TreasuryLedger {
  private readonly permissions: EffectivePermissionsService;

  constructor(private readonly client: DatabaseClient) {
    this.permissions = new EffectivePermissionsService(client);
  }

  async write(
    actorUserId: string,
    key: string | undefined,
    permission: string,
    action: string,
    input: unknown,
    prepare: (transaction: TreasuryTx, now: Date) => Promise<EventDraft>,
    context: WriteContext = {},
  ): Promise<{ id: string }> {
    if (!key || !idempotencyKeyPattern.test(key)) {
      throw new BadRequestException('La solicitud requiere una clave de idempotencia válida.');
    }
    const keyHash = sha256(key);
    const requestHash = sha256(JSON.stringify([action, normalizeRequest(input)]));
    const run = async (transaction: TreasuryTx) => {
      // Serialize commands that share a cut, carrying value, settlement source,
      // or adjustment.
      await lockTreasury(transaction);
      const actor = await transaction.user.findUnique({
        where: { id: actorUserId },
        select: { status: true, activatedAt: true },
      });
      if (!actor || actor.status !== 'ACTIVE' || !actor.activatedAt ||
          !(await this.permissions.hasPermissionUsing(transaction, actorUserId, permission))) {
        throw new ForbiddenException('No tenés permiso para esta operación de Tesorería.');
      }
      const previous = await transaction.treasuryEvent.findUnique({
        where: { actorUserId_keyHash: { actorUserId, keyHash } },
        select: { id: true, requestHash: true },
      });
      if (previous) {
        if (previous.requestHash !== requestHash) {
          throw new ConflictException('La solicitud original tiene datos distintos.');
        }
        return { id: previous.id };
      }
      const { postings, ...draft } = await prepare(transaction, new Date());
      const event = await transaction.treasuryEvent.create({
        data: { ...draft, actorUserId, keyHash, requestHash },
        select: { id: true },
      });
      if (postings?.length) {
        await transaction.treasuryPosting.createMany({
          data: postings.map(({ pocketId, amount, bookNio }) => ({
            eventId: event.id,
            pocketId,
            amount: moneyValue(amount),
            bookNio: bookNio === undefined ? null : moneyValue(bookNio),
          })),
        });
      }
      await transaction.auditLog.create({
        data: {
          action: 'treasury.event_recorded',
          actorUserId,
          entityType: 'TreasuryEvent',
          entityId: event.id,
          metadata: {
            kind: draft.kind,
            occurredAt: draft.occurredAt.toISOString(),
            sourceEventId: draft.sourceEventId ?? null,
            salePaymentId: draft.salePaymentId ?? null,
            financialEntryId: draft.financialEntryId ?? null,
            postingCount: postings?.length ?? 0,
            ...context.origin,
          },
        },
      });
      return event;
    };
    try {
      return await (context.transaction
        ? run(context.transaction)
        : this.client.$transaction(run, { isolationLevel: 'ReadCommitted', timeout: 15_000 }));
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('Ya existe un registro para esta operación o cuenta.');
      }
      throw error;
    }
  }
}

export async function getPocket(transaction: TreasuryTx, id: string | undefined): Promise<TreasuryPocket> {
  if (!id) return invalid('Seleccioná una cuenta y su moneda.');
  const pocket = await transaction.treasuryPocket.findUnique({ where: { id }, include: { account: true } });
  return pocket ?? invalid('La cuenta y moneda seleccionadas no existen.');
}

export async function balance(transaction: TreasuryTx, pocketId: string) {
  const { _sum } = await transaction.treasuryPosting.aggregate({
    where: { pocketId },
    _sum: { amount: true, bookNio: true },
  });
  return {
    principal: parseAmount(_sum.amount?.toFixed(2) ?? '0', true),
    bookNio: parseAmount(_sum.bookNio?.toFixed(2) ?? '0', true),
  };
}

export function opening(transaction: TreasuryTx) {
  return transaction.treasuryEvent.findFirst({
    where: { kind: 'OPENING' },
    select: { occurredAt: true },
  });
}

export function activeRate(
  transaction: TreasuryTx,
  at?: Date,
): Promise<{ referenceRate: Prisma.Decimal | null; occurredAt: Date; kind: TreasuryEventKind } | null> {
  return transaction.treasuryEvent.findFirst({
    where: { referenceRate: { not: null }, ...(at ? { occurredAt: { lte: at } } : {}) },
    orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: { referenceRate: true, occurredAt: true, kind: true },
  });
}
