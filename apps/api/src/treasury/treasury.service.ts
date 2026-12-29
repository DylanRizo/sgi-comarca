import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { DatabaseClient, Prisma } from '@sgi/database';
import { treasuryCurrencies } from '@sgi/contracts';
import type {
  TreasuryAccountInput,
  TreasuryChoices,
  TreasuryEventKind,
  TreasuryEventView,
  TreasuryMovementInput,
  TreasuryOpeningInput,
  TreasuryOverview,
} from '@sgi/contracts';

import { centsToMoney } from '../common/money.js';
import type { WriteContext } from '../common/write-context.js';
import { EffectivePermissionsService } from '../auth/application/effective-permissions.service.js';
import { activeRate, getPocket, opening, TreasuryLedger, type TreasuryTx } from './treasury-ledger.js';
import { adjustmentPosting, prepareMovement } from './treasury-movements.js';
import { invalid, managuaDate, parseAmount, parseRate, toNio } from './treasury-values.js';

const requested = { include: { account: { select: { name: true, holderUserId: true } } } };
const activity = {
  actor: { select: { displayName: true } },
  adjustmentPocket: requested,
  sourceEvent: { select: { actorUserId: true, adjustmentAmount: true, adjustmentPocket: requested } },
  postings: { include: { pocket: { include: { account: { select: { name: true } } } } } },
} satisfies Prisma.TreasuryEventInclude;

/** The kinds that end a pending adjustment (ADR-033). Each request has one at most. */
export const adjustmentResolutions = ['ADJUSTMENT', 'ADJUSTMENT_REJECTION'] satisfies TreasuryEventKind[];
const unresolved: Prisma.TreasuryEventWhereInput = {
  kind: 'ADJUSTMENT_REQUEST',
  derivedEvents: { none: { kind: { in: adjustmentResolutions } } },
};
const repeatedApprovalDays = 30;

type AdjustmentTarget = { adjustmentPocketId: string | null; adjustmentAmount: Prisma.Decimal | null };
function sameAdjustment(left: AdjustmentTarget, right: AdjustmentTarget): boolean {
  return left.adjustmentPocketId === right.adjustmentPocketId &&
    left.adjustmentAmount?.toFixed(2) === right.adjustmentAmount?.toFixed(2);
}

function toEvent(row: Prisma.TreasuryEventGetPayload<{ include: typeof activity }>): TreasuryEventView {
  const rejection = row.kind === 'ADJUSTMENT_REJECTION' ? row.sourceEvent : null;
  const { adjustmentPocket, adjustmentAmount } = rejection ?? row;
  return {
    id: row.id,
    kind: row.kind,
    occurredAt: row.occurredAt.toISOString(),
    actorName: row.actor.displayName,
    note: row.note,
    resultNio: row.resultNio?.toFixed(2) ?? null,
    exchangeDifferenceNio: row.exchangeDifferenceNio?.toFixed(2) ?? null,
    adjustment: adjustmentPocket && adjustmentAmount ? {
      accountName: adjustmentPocket.account.name,
      currency: adjustmentPocket.currency,
      amount: adjustmentAmount.toFixed(2),
    } : null,
    withdrawn: rejection && rejection.actorUserId === row.actorUserId,
    postings: row.postings.map(({ pocket, amount }) => ({
      accountName: pocket.account.name,
      currency: pocket.currency,
      amount: amount.toFixed(2),
    })),
  };
}

/**
 * ADR-032. An entry dated before the opening left before the cut, so the
 * opening balance already reflects it and no account can take it.
 */
function sinceOpeningDay(start: { occurredAt: Date }) {
  return { gte: new Date(`${managuaDate(start.occurredAt)}T00:00:00.000Z`) };
}

export class TreasuryService {
  private readonly ledger: TreasuryLedger;

  constructor(private readonly client: DatabaseClient) {
    this.ledger = new TreasuryLedger(client);
  }

  createAccount(actor: string, key: string | undefined, input: TreasuryAccountInput, context?: WriteContext) {
    return this.ledger.write(actor, key, 'treasury.manage', 'account', input, async (transaction, now) => {
      const name = input.name.trim();
      if (!name || (['CASH', 'PARTNER_RECEIVABLE'].includes(input.kind) && !input.holderUserId)) {
        return invalid('La cuenta necesita nombre y, según el tipo, una persona titular.');
      }
      if (input.holderUserId && !(await transaction.user.findUnique({
        where: { id: input.holderUserId }, select: { id: true },
      }))) return invalid('La persona titular no existe.');
      await transaction.treasuryAccount.create({
        data: {
          name,
          kind: input.kind,
          holderUserId: input.holderUserId ?? null,
          pockets: { create: input.currencies.map((currency) => ({ currency })) },
        },
      });
      return { kind: 'ACCOUNT_CREATED', occurredAt: now, note: name };
    }, context);
  }

  open(actor: string, key: string | undefined, input: TreasuryOpeningInput) {
    return this.ledger.write(actor, key, 'treasury.manage', 'opening', input, async (transaction) => {
      if (await opening(transaction)) throw new ConflictException('La apertura ya está registrada.');
      const closing = await transaction.dailyClosing.findUnique({
        where: { id: input.closingId },
        select: { status: true, origin: true, closedAt: true },
      });
      if (closing?.origin !== 'OPERATIONAL' || closing.status !== 'CLOSED') {
        return invalid('Elegí un cierre operativo guardado.');
      }
      const pockets = await transaction.treasuryPocket.findMany({ include: { account: true } });
      const amounts = new Map(input.balances.map((item) => [item.pocketId, item]));
      if (!pockets.length || pockets.length !== amounts.size || amounts.size !== input.balances.length) {
        return invalid('Registrá un saldo observado para cada cuenta y moneda.');
      }
      const postings = pockets.map((pocket) => {
        const item = amounts.get(pocket.id);
        if (!item) return invalid('Falta el saldo de una cuenta o moneda.');
        const amount = parseAmount(item.amount, true);
        if (amount < 0n && (pocket.account.kind === 'CASH' || pocket.account.kind === 'PARTNER_RECEIVABLE')) {
          return invalid('Revisá el saldo inicial de caja o por cobrar.');
        }
        if (pocket.account.kind === 'CARD' && pocket.currency === 'USD') {
          const bookNio = amount === 0n && item.bookNio === undefined ? 0n : parseAmount(item.bookNio, true);
          if ((amount === 0n && bookNio !== 0n) || (amount > 0n && bookNio <= 0n) || (amount < 0n && bookNio >= 0n)) {
            return invalid('Indicá la base documentada en córdobas para el saldo de tarjeta en USD.');
          }
          return { pocketId: pocket.id, amount, bookNio };
        }
        if (item.bookNio !== undefined) return invalid('La base en NIO aplica al saldo de tarjeta en USD.');
        return { pocketId: pocket.id, amount };
      });
      return {
        kind: 'OPENING',
        occurredAt: closing.closedAt,
        note: 'Saldos observados al cierre de apertura',
        closingId: input.closingId,
        postings,
      };
    });
  }

  /** `requireApproval` keeps an adjustment as a request whatever its amount (ADR-032). */
  record(
    actor: string,
    key: string | undefined,
    input: TreasuryMovementInput,
    { requireApproval, ...context }: WriteContext & { requireApproval?: boolean } = {},
  ) {
    return this.ledger.write(actor, key, 'treasury.manage', 'movement', input,
      (transaction, now) => prepareMovement(transaction, input, now, requireApproval), context);
  }

  approve(actor: string, key: string | undefined, id: string) {
    return this.ledger.write(actor, key, 'treasury.adjustments.approve', 'approval', { id }, async (transaction) => {
      const { request, pocket, amount } = await this.adjustmentRequest(transaction, id);
      if (request.actorUserId === actor || pocket.account.holderUserId === actor) {
        throw new ForbiddenException('La aprobación corresponde a otro socio con permiso.');
      }
      this.requirePending(request);
      return {
        kind: 'ADJUSTMENT',
        occurredAt: request.occurredAt,
        note: request.note,
        sourceEventId: id,
        postings: [await adjustmentPosting(transaction, pocket, amount, request.occurredAt)],
      };
    });
  }

  /** Another partner turns the request down. The holder could hide a shortage this way. */
  reject(actor: string, key: string | undefined, id: string, reason: string) {
    return this.close(actor, key, 'treasury.adjustments.approve', 'rejection', id, reason, (request, holder) => {
      if (request === actor) throw new ForbiddenException('Vos pediste este ajuste: retiralo en lugar de rechazarlo.');
      if (holder === actor) throw new ForbiddenException('El rechazo corresponde a otro socio: sos titular de la cuenta.');
    });
  }

  /** Whoever asked for the adjustment takes it back. */
  withdraw(actor: string, key: string | undefined, id: string, reason: string) {
    return this.close(actor, key, 'treasury.manage', 'withdrawal', id, reason, (request) => {
      if (request !== actor) throw new ForbiddenException('Solo quien pidió el ajuste puede retirarlo.');
    });
  }

  private close(
    actor: string,
    key: string | undefined,
    permission: string,
    action: string,
    id: string,
    reason: string,
    authorize: (requestedBy: string, holder: string | null) => void,
  ) {
    const note = reason.trim();
    return this.ledger.write(actor, key, permission, action, { id, reason: note }, async (transaction, now) => {
      if (!note) return invalid('Indicá el motivo.');
      const { request, pocket } = await this.adjustmentRequest(transaction, id);
      authorize(request.actorUserId, pocket.account.holderUserId);
      this.requirePending(request);
      return { kind: 'ADJUSTMENT_REJECTION', occurredAt: now, note, sourceEventId: id };
    });
  }

  private async adjustmentRequest(transaction: TreasuryTx, id: string) {
    const request = await transaction.treasuryEvent.findUnique({
      where: { id },
      include: { derivedEvents: { where: { kind: { in: adjustmentResolutions } }, select: { kind: true } } },
    });
    if (request?.kind !== 'ADJUSTMENT_REQUEST' || request.adjustmentAmount === null || !request.adjustmentPocketId) {
      return invalid('Seleccioná una solicitud de ajuste.');
    }
    return {
      request,
      pocket: await getPocket(transaction, request.adjustmentPocketId),
      amount: parseAmount(request.adjustmentAmount.toFixed(2), true),
    };
  }

  private requirePending({ derivedEvents: [resolution] }: { derivedEvents: { kind: TreasuryEventKind }[] }) {
    if (resolution) {
      throw new ConflictException(resolution.kind === 'ADJUSTMENT'
        ? 'El ajuste ya fue aprobado.' : 'La solicitud ya fue rechazada o retirada.');
    }
  }

  /** `viewer` only marks which pending requests are theirs. */
  overview(viewer?: string): Promise<TreasuryOverview> {
    return this.client.$transaction(async (transaction) => {
      const start = await opening(transaction);
      const [reference, accounts, totals, recent, pending, approved, unlinkedFinance, unlinkedSales] = await Promise.all([
        activeRate(transaction),
        transaction.treasuryAccount.findMany({
          orderBy: [{ kind: 'asc' }, { name: 'asc' }],
          include: { pockets: { orderBy: { currency: 'asc' } }, holder: { select: { displayName: true } } },
        }),
        transaction.treasuryPosting.groupBy({ by: ['pocketId'], _sum: { amount: true } }),
        transaction.treasuryEvent.findMany({
          orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          include: activity,
          take: 30,
        }),
        transaction.treasuryEvent.findMany({
          where: unresolved,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          include: activity,
          take: 30,
        }),
        transaction.treasuryEvent.findMany({
          where: {
            kind: 'ADJUSTMENT', sourceEventId: { not: null },
            createdAt: { gte: new Date(Date.now() - repeatedApprovalDays * 86_400_000) },
          },
          select: { sourceEvent: { select: { adjustmentPocketId: true, adjustmentAmount: true } } },
        }),
        start ? transaction.financialEntry.count({
          where: { origin: 'OPERATIONAL', currencyCode: { in: [...treasuryCurrencies] },
            createdAt: { gt: start.occurredAt }, businessDate: sinceOpeningDay(start), treasuryEvent: null },
        }) : 0,
        start ? transaction.salePayment.count({
          where: { paidAt: { gt: start.occurredAt }, amount: { gt: 0 },
            currencyCode: { in: [...treasuryCurrencies] }, treasuryEvent: null },
        }) : 0,
      ]);
      const sums = new Map(totals.map((entry) => [entry.pocketId, parseAmount(entry._sum.amount?.toFixed(2) ?? '0', true)]));
      const byCurrency = { NIO: { available: 0n, debt: 0n }, USD: { available: 0n, debt: 0n } };
      const accountViews = accounts.map((account) => ({
        id: account.id,
        name: account.name,
        kind: account.kind,
        holderName: account.holder?.displayName ?? null,
        pockets: account.pockets.map(({ id, currency }) => {
          const balance = sums.get(id) ?? 0n;
          if (account.kind === 'CASH' || account.kind === 'BANK') byCurrency[currency].available += balance;
          if (account.kind === 'CARD' && balance > 0n) byCurrency[currency].debt += balance;
          return { id, currency, balance: start ? centsToMoney(balance) : null };
        }),
      }));
      const referenceRate = reference?.referenceRate ? parseRate(reference.referenceRate.toFixed(12)) : null;
      const available = start && (referenceRate !== null || byCurrency.USD.available === 0n)
        ? byCurrency.NIO.available + (referenceRate === null ? 0n : toNio(byCurrency.USD.available, referenceRate))
        : null;
      const debt = referenceRate !== null || byCurrency.USD.debt === 0n
        ? byCurrency.NIO.debt + (referenceRate === null ? 0n : toNio(byCurrency.USD.debt, referenceRate))
        : null;
      return {
        openedAt: start?.occurredAt.toISOString() ?? null,
        accounts: accountViews,
        unallocated: { financeEntries: unlinkedFinance, saleReceipts: unlinkedSales },
        byCurrency: start ? treasuryCurrencies.map((currency) => ({
          currency,
          available: centsToMoney(byCurrency[currency].available),
          debt: centsToMoney(byCurrency[currency].debt),
        })) : [],
        availableNio: available === null ? null : centsToMoney(available),
        freeNio: available === null || debt === null ? null : centsToMoney(available - debt),
        rate: reference?.referenceRate ? {
          value: reference.referenceRate.toString(),
          occurredAt: reference.occurredAt.toISOString(),
          source: reference.kind === 'REFERENCE_RATE' ? 'MANUAL' : 'PAYMENT',
        } : null,
        recent: recent.map(toEvent),
        pendingAdjustments: pending.map((row) => ({
          ...toEvent(row),
          requestedByViewer: row.actorUserId === viewer,
          heldByViewer: viewer !== undefined && row.adjustmentPocket?.account.holderUserId === viewer,
          repeated: approved.some(({ sourceEvent }) => sourceEvent && sameAdjustment(sourceEvent, row))
            ? 'APPROVED' as const
            : pending.some((other) => other.id !== row.id && sameAdjustment(other, row)) ? 'PENDING' as const : null,
        })),
      };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async choices(actor: string): Promise<TreasuryChoices> {
    if (!(await new EffectivePermissionsService(this.client).hasPermission(actor, 'treasury.read'))) {
      throw new ForbiddenException('No tenés permiso para consultar las cuentas de Tesorería.');
    }
    const start = await opening(this.client);
    if (!start) {
      const closings = await this.client.dailyClosing.findMany({
        where: { status: 'CLOSED', origin: 'OPERATIONAL' },
        orderBy: { closedAt: 'desc' },
        select: { id: true, businessDate: true, closedAt: true },
        take: 30,
      });
      return {
        closings: closings.map(({ id, businessDate, closedAt }) => ({
          id, businessDate: businessDate.toISOString().slice(0, 10), closedAt: closedAt.toISOString(),
        })),
        financeEntries: [],
        saleReceipts: [],
        cardCharges: [],
      };
    }
    const [finance, receipts, cardCharges] = await Promise.all([
      this.client.financialEntry.findMany({
        where: {
          origin: 'OPERATIONAL',
          currencyCode: { in: [...treasuryCurrencies] },
          treasuryEvent: null,
          createdAt: { gt: start.occurredAt },
          businessDate: sinceOpeningDay(start),
        },
        include: { category: { select: { name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
      this.client.salePayment.findMany({
        where: { paidAt: { gt: start.occurredAt }, amount: { gt: 0 }, currencyCode: { in: [...treasuryCurrencies] }, treasuryEvent: null },
        include: { parts: { orderBy: { position: 'asc' } }, sale: { select: { saleNumber: true } } },
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
      this.client.$queryRaw<{
        id: string; note: string; occurred_at: Date; amount: string; currency: 'NIO' | 'USD';
      }[]>`
        SELECT charge.id, charge.note, charge.occurred_at, uncredited.amount::text, pocket.currency
        FROM treasury_events charge
        JOIN treasury_postings posting ON posting.event_id = charge.id
        JOIN treasury_pockets pocket ON pocket.id = posting.pocket_id
        JOIN treasury_accounts account ON account.id = pocket.account_id
        CROSS JOIN LATERAL (
          SELECT posting.amount + coalesce(sum(credit_post.amount), 0) AS amount
          FROM treasury_events credit
          JOIN treasury_postings credit_post
            ON credit_post.event_id = credit.id AND credit_post.pocket_id = posting.pocket_id
          WHERE credit.kind = 'CARD_CREDIT' AND credit.source_event_id = charge.id
        ) uncredited
        WHERE charge.kind IN ('CARD_EXPENSE', 'CARD_FEE', 'CARD_PURCHASE', 'FINANCE_ENTRY')
          AND account.kind = 'CARD' AND uncredited.amount > 0
        ORDER BY charge.occurred_at DESC, charge.id
      `,
    ]);
    const currency = (code: string) => code === 'USD' ? 'USD' as const : 'NIO' as const;
    return {
      closings: [],
      cardCharges: cardCharges.map((charge) => ({
        id: charge.id, note: charge.note, occurredAt: charge.occurred_at.toISOString(),
        amount: charge.amount, currency: charge.currency,
      })),
      financeEntries: finance.map((entry) => ({
        id: entry.id,
        label: [entry.category?.name, entry.description].filter(Boolean).join(' · ') || 'Movimiento de Finanzas',
        occurredAt: entry.businessDate.toISOString().slice(0, 10),
        currency: currency(entry.currencyCode),
        parts: [{ position: 0, amount: entry.amount.toFixed(2), method: entry.entryType }],
      })),
      saleReceipts: receipts.map((receipt) => ({
        id: receipt.id,
        label: receipt.sale.saleNumber,
        occurredAt: receipt.paidAt.toISOString(),
        currency: currency(receipt.currencyCode),
        parts: (receipt.parts.length ? receipt.parts : [{ position: 0, methodText: receipt.methodText, amount: receipt.amount }])
          .map((part) => ({ position: part.position, amount: part.amount.toFixed(2), method: part.methodText })),
      })),
    };
  }
}
