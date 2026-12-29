import type { TreasuryAccountKind, TreasuryCurrency } from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { centsToMoney, moneyToCents } from '../common/money.js';
import type { WriteContext } from '../common/write-context.js';
import type { CreateFinancialEntryService } from '../finances/create-financial-entry.service.js';
import type { FinanceReadService } from '../finances/finance-read.service.js';
import { sha256 } from '../finances/finance-request.canonical.js';
import type { McpFinanceWriteTool } from '../integrations/integration-key.service.js';
import { lockTreasury, opening } from '../treasury/treasury-ledger.js';
import {
  managuaDate,
  parseRate,
  rateValue,
} from '../treasury/treasury-values.js';
import {
  adjustmentResolutions,
  type TreasuryService,
} from '../treasury/treasury.service.js';

type Transaction = Prisma.TransactionClient;

/** A problem the person can fix. Its message is shown as is. */
export class McpWriteError extends Error {}

/** Unwinds a preview: the work was real, and none of it may stay. */
class PreviewRollback<T> extends Error {
  constructor(readonly outcome: T) {
    super('Preview rolled back.');
  }
}

export interface LedgerKey {
  keyId: string;
  ownerUserId: string;
}
interface WriteRequest {
  reference: string;
  confirm?: boolean | undefined;
}
interface Moment {
  date: string;
  time?: string | undefined;
}
interface Written {
  eventId?: string;
  financialEntryId?: string;
  warnings: string[];
}
interface Step {
  transaction: Transaction;
  key: string;
  linkKey: string;
  context: WriteContext;
  /** The reference was already used for this same request. */
  replay: boolean;
}

const eventInclude = {
  category: { select: { name: true } },
  adjustmentPocket: { include: { account: true } },
  postings: { include: { pocket: { include: { account: true } } } },
} satisfies Prisma.TreasuryEventInclude;

const managuaTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Managua',
});
const civilDate = (value: Date) => value.toISOString().slice(0, 10);

/** The same amount written two ways must not look like different data. */
function money(value: string): string {
  const negative = value.startsWith('-');
  const cents = moneyToCents(negative ? value.slice(1) : value);
  if (cents === null)
    throw new McpWriteError('Usá un monto válido con hasta dos decimales.');
  return centsToMoney(negative ? -cents : cents);
}
const cents = (value: { toFixed(digits: number): string }) => {
  const text = value.toFixed(2);
  return text.startsWith('-')
    ? -(moneyToCents(text.slice(1)) ?? 0n)
    : (moneyToCents(text) ?? 0n);
};
const plainName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase();

export const cardMovements = {
  CARD_EXPENSE: ['cardPocketId', 'amount', 'exchangeRate', 'categoryId'],
  CARD_PURCHASE: ['cardPocketId', 'amount', 'exchangeRate'],
  CARD_FEE: ['cardPocketId', 'amount', 'exchangeRate'],
  CARD_CREDIT: ['chargeId', 'amount'],
  CARD_PAYMENT: [
    'cardPocketId',
    'bankPocketId',
    'amount',
    'settledAmount',
    'fee',
  ],
} as const;
export type CardMovement = keyof typeof cardMovements;
const optionalCardFields = ['exchangeRate', 'fee'];

export interface CardMovementInput extends WriteRequest, Moment {
  type: CardMovement;
  note: string;
  amount: string;
  cardPocketId?: string | undefined;
  bankPocketId?: string | undefined;
  settledAmount?: string | undefined;
  exchangeRate?: string | undefined;
  categoryId?: string | undefined;
  fee?: string | undefined;
  chargeId?: string | undefined;
}

/**
 * ADR-032. Translates an assistant's request to the Finance and Treasury
 * services and describes what they recorded. Accounting rules live there: this
 * adapter only adds the preview, the reference and warnings.
 */
export class McpFinanceLedger {
  constructor(
    private readonly client: DatabaseClient,
    private readonly treasury: TreasuryService,
    private readonly entries: CreateFinancialEntryService,
    private readonly finances: Pick<FinanceReadService, 'categories'>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  forKey(key: LedgerKey, writable: boolean) {
    return {
      accounts: () => this.accounts(),
      categories: async () => ({
        items: (await this.finances.categories()).map(
          ({ id, code, name, entryType, active }) => ({
            id,
            code,
            name,
            type: entryType,
            active,
          }),
        ),
      }),
      activity: () => this.activity(key.ownerUserId),
      ...(writable
        ? {
            writes: {
              createAccount: this.createAccount.bind(this, key),
              cardMovement: this.cardMovement.bind(this, key),
              expense: this.expense.bind(this, key),
              assignExpense: this.assignExpense.bind(this, key),
              assignReceipt: this.assignReceipt.bind(this, key),
              requestAdjustment: this.requestAdjustment.bind(this, key),
            },
          }
        : {}),
    };
  }

  private async accounts() {
    const { openedAt, accounts } = await this.treasury.overview();
    return {
      openedAt: openedAt && managuaTime.format(new Date(openedAt)),
      items: accounts.map(({ name, kind, pockets }) => ({
        account: name,
        kind,
        pockets: pockets.map(({ id, currency, balance }) => ({
          pocketId: id,
          currency,
          balance,
        })),
      })),
    };
  }

  private async activity(owner: string) {
    const [overview, choices] = await Promise.all([
      this.treasury.overview(),
      this.treasury.choices(owner),
    ]);
    const at = (value: string) => managuaTime.format(new Date(value));
    return {
      recent: overview.recent.map((event) => ({
        id: event.id,
        kind: event.kind,
        occurredAt: at(event.occurredAt),
        note: event.note,
        resultNio: event.resultNio,
        postings: event.postings.map(({ accountName, currency, amount }) => ({
          account: accountName,
          currency,
          amount,
        })),
      })),
      pendingAdjustments: overview.pendingAdjustments.map((event) => ({
        id: event.id,
        occurredAt: at(event.occurredAt),
        note: event.note,
        account: event.adjustment?.accountName ?? '',
        currency: event.adjustment?.currency ?? ('NIO' as const),
        amount: event.adjustment?.amount ?? '0.00',
      })),
      entriesWithoutAccount: choices.financeEntries.map((entry) => ({
        id: entry.id,
        description: entry.label,
        date: entry.occurredAt,
        currency: entry.currency,
        amount: entry.parts[0]?.amount ?? '0.00',
        type: entry.parts[0]?.method ?? '',
      })),
      receiptsWithoutAccount: choices.saleReceipts.map((receipt) => ({
        id: receipt.id,
        saleNumber: receipt.label,
        paidAt: at(receipt.occurredAt),
        currency: receipt.currency,
        parts: receipt.parts,
      })),
      reversibleCharges: choices.cardCharges.map((charge) => ({
        id: charge.id,
        note: charge.note,
        occurredAt: at(charge.occurredAt),
        currency: charge.currency,
        remaining: charge.amount,
      })),
    };
  }

  private createAccount(
    owner: LedgerKey,
    input: WriteRequest & {
      name: string;
      kind: 'BANK' | 'CARD';
      currencies: TreasuryCurrency[];
    },
  ) {
    const name = input.name.trim();
    return this.write(owner, 'create_treasury_account', input, async (step) => {
      const warnings = [
        'La cuenta no se puede renombrar ni borrar. Revisá nombre, tipo y monedas.',
      ];
      if (!step.replay) {
        const existing = await step.transaction.treasuryAccount.findMany({
          select: { kind: true, name: true },
        });
        if (existing.some((account) => account.name === name))
          throw new McpWriteError(`Ya existe la cuenta «${name}».`);
        const similar = existing.filter(
          (account) =>
            account.kind === input.kind ||
            plainName(account.name) === plainName(name),
        );
        if (similar.length)
          warnings.push(
            `Ya existen cuentas parecidas: ${similar
              .map((account) => `«${account.name}»`)
              .join(', ')}. Confirmá que no sea la misma.`,
          );
      }
      const { id } = await this.treasury.createAccount(
        owner.ownerUserId,
        step.key,
        { name, kind: input.kind, currencies: [...input.currencies].sort() },
        step.context,
      );
      return { eventId: id, warnings };
    });
  }

  private cardMovement(owner: LedgerKey, input: CardMovementInput) {
    const allowed: readonly string[] = cardMovements[input.type];
    const given = (
      [
        'cardPocketId',
        'bankPocketId',
        'settledAmount',
        'exchangeRate',
        'categoryId',
        'fee',
        'chargeId',
      ] as const
    ).filter((field) => input[field] !== undefined);
    const extra = given.filter((field) => !allowed.includes(field));
    const missing = allowed.filter(
      (field) =>
        field !== 'amount' &&
        !optionalCardFields.includes(field) &&
        !given.some((name) => name === field),
    );
    if (extra.length)
      throw new McpWriteError(
        `${input.type} no usa ${extra.join(', ')}. Quitá esos datos.`,
      );
    if (missing.length)
      throw new McpWriteError(
        `Para ${input.type} falta indicar ${missing.join(', ')}.`,
      );
    return this.write(owner, 'record_card_movement', input, async (step) => {
      const payment = input.type === 'CARD_PAYMENT';
      const amount = money(input.amount);
      const { id } = await this.treasury.record(
        owner.ownerUserId,
        step.key,
        {
          kind: input.type,
          note: input.note.trim(),
          occurredAt: await this.moment(step, input),
          amount,
          ...(payment
            ? {
                pocketId: input.bankPocketId!,
                targetPocketId: input.cardPocketId!,
                targetAmount: money(input.settledAmount!),
              }
            : input.type === 'CARD_CREDIT'
              ? { sourceId: input.chargeId! }
              : { pocketId: input.cardPocketId! }),
          ...(input.fee === undefined ? {} : { fee: money(input.fee) }),
          ...(input.categoryId ? { categoryId: input.categoryId } : {}),
          ...(input.exchangeRate === undefined
            ? {}
            : { rate: rateValue(parseRate(input.exchangeRate)) }),
        },
        step.context,
      );
      return {
        eventId: id,
        warnings: step.replay
          ? []
          : await this.similar(step.transaction, input.date, amount, {
              eventId: id,
            }),
      };
    });
  }

  private expense(
    owner: LedgerKey,
    input: WriteRequest &
      Moment & {
        amount: string;
        categoryId: string;
        description: string;
        pocketId?: string | undefined;
      },
  ) {
    return this.write(owner, 'record_expense', input, async (step) => {
      const { transaction } = step;
      const start = await opening(transaction);
      const openingDay = start && managuaDate(start.occurredAt);
      const beforeOpening = openingDay !== null && input.date < openingDay;
      if (input.date > managuaDate(this.now()))
        throw new McpWriteError('La fecha del gasto no puede ser futura.');
      if (input.pocketId && beforeOpening)
        throw new McpWriteError(
          `La apertura de Tesorería fue el ${openingDay} y su saldo ya refleja este gasto. Registralo sin cuenta.`,
        );
      const amount = money(input.amount);
      const description = input.description.trim();
      const entry = await this.entries.create(
        owner.ownerUserId,
        step.key,
        {
          amount,
          businessDate: input.date,
          categoryId: input.categoryId,
          description,
          entryType: 'EXPENSE',
          responsibleUserId: owner.ownerUserId,
        },
        step.context,
      );
      let eventId: string | undefined;
      if (step.replay) {
        const linked = await transaction.treasuryEvent.findUnique({
          select: { id: true },
          where: {
            actorUserId_keyHash: {
              actorUserId: owner.ownerUserId,
              keyHash: sha256(step.linkKey),
            },
          },
        });
        if (Boolean(linked) !== Boolean(input.pocketId))
          throw new McpWriteError(
            linked
              ? 'Esa referencia ya registró el gasto con una cuenta. Repetí los mismos datos.'
              : 'Esa referencia ya registró el gasto sin cuenta. Para vincularlo usá assign_expense_account.',
          );
      }
      if (input.pocketId) {
        await this.requireLiquid(transaction, input.pocketId);
        ({ id: eventId } = await this.treasury.record(
          owner.ownerUserId,
          step.linkKey,
          {
            kind: 'FINANCE_ENTRY',
            note: description,
            occurredAt: await this.moment(step, input),
            pocketId: input.pocketId,
            sourceId: entry.id,
          },
          step.context,
        ));
      }
      const warnings = step.replay
        ? []
        : await this.similar(transaction, input.date, amount, {
            financialEntryId: entry.id,
          });
      if (!input.pocketId && openingDay !== null)
        warnings.push(
          beforeOpening
            ? 'Es anterior a la apertura de Tesorería: cuenta como gasto y no cambia ningún saldo.'
            : 'Quedará pendiente de vincular a la cuenta que lo pagó.',
        );
      return {
        financialEntryId: entry.id,
        ...(eventId ? { eventId } : {}),
        warnings,
      };
    });
  }

  private assignExpense(
    owner: LedgerKey,
    input: WriteRequest & {
      financialEntryId: string;
      pocketId: string;
      time?: string | undefined;
      note?: string | undefined;
    },
  ) {
    return this.write(owner, 'assign_expense_account', input, async (step) => {
      const entry = await step.transaction.financialEntry.findUnique({
        select: { businessDate: true, entryType: true },
        where: { id: input.financialEntryId },
      });
      if (entry?.entryType !== 'EXPENSE')
        throw new McpWriteError(
          'Ese gasto no existe. Tomá el id de entriesWithoutAccount en list_treasury_activity.',
        );
      const { id } = await this.treasury.record(
        owner.ownerUserId,
        step.key,
        {
          kind: 'FINANCE_ENTRY',
          note: input.note?.trim() || 'Cuenta asignada a un gasto registrado',
          occurredAt: await this.moment(step, {
            date: civilDate(entry.businessDate),
            time: input.time,
          }),
          pocketId: input.pocketId,
          sourceId: input.financialEntryId,
        },
        step.context,
      );
      return { eventId: id, warnings: [] };
    });
  }

  private assignReceipt(
    owner: LedgerKey,
    input: WriteRequest & {
      receiptId: string;
      allocations: { position: number; pocketId: string }[];
      note?: string | undefined;
    },
  ) {
    return this.write(owner, 'assign_sale_receipt', input, async (step) => {
      const receipt = await step.transaction.salePayment.findUnique({
        select: { paidAt: true, parts: { select: { position: true } } },
        where: { id: input.receiptId },
      });
      if (!receipt)
        throw new McpWriteError(
          'Ese cobro no existe. Tomá el id de receiptsWithoutAccount en list_treasury_activity.',
        );
      // A receipt paid with one method has no parts: it is position 0.
      const positions = (
        receipt.parts.length ? receipt.parts : [{ position: 0 }]
      )
        .map(({ position }) => position)
        .sort((left, right) => left - right);
      const given = input.allocations
        .map(({ position }) => position)
        .sort((left, right) => left - right);
      if (positions.join() !== given.join())
        throw new McpWriteError(
          `Asigná una cuenta a cada partida del cobro. Posiciones: ${positions.join(', ')}.`,
        );
      const { id } = await this.treasury.record(
        owner.ownerUserId,
        step.key,
        {
          kind: 'SALE_RECEIPT',
          note: input.note?.trim() || 'Cuenta asignada a un cobro',
          occurredAt: receipt.paidAt.toISOString(),
          sourceId: input.receiptId,
          allocations: input.allocations
            .map(({ position, pocketId }) => ({ position, pocketId }))
            .sort((left, right) => left.position - right.position),
        },
        step.context,
      );
      return { eventId: id, warnings: [] };
    });
  }

  private requestAdjustment(
    owner: LedgerKey,
    input: WriteRequest &
      Moment & { pocketId: string; amount: string; note: string },
  ) {
    return this.write(owner, 'request_adjustment', input, async (step) => {
      const amount = money(input.amount);
      const pending = step.replay
        ? 0
        : await step.transaction.treasuryEvent.count({
            where: {
              adjustmentAmount: amount,
              adjustmentPocketId: input.pocketId,
              derivedEvents: { none: { kind: { in: adjustmentResolutions } } },
              kind: 'ADJUSTMENT_REQUEST',
            },
          });
      const { id } = await this.treasury.record(
        owner.ownerUserId,
        step.key,
        {
          kind: 'ADJUSTMENT',
          note: input.note.trim(),
          occurredAt: await this.moment(step, input),
          pocketId: input.pocketId,
          amount,
        },
        { ...step.context, requireApproval: true },
      );
      return {
        eventId: id,
        warnings: [
          'El saldo cambia solo cuando otro socio con permiso apruebe el ajuste en la web. No puede aprobarlo quien lo pide ni el titular de la cuenta.',
          'Si es un error, quien la pidió puede retirarla en la web.',
          ...(pending
            ? [
                'Ya hay una solicitud pendiente igual para esa cuenta. Aprobar las dos duplicaría el ajuste.',
              ]
            : []),
        ],
      };
    });
  }

  /**
   * Runs the real write. A preview does the same and always rolls back, so it
   * cannot disagree with what confirming would record.
   */
  private async write(
    owner: LedgerKey,
    tool: McpFinanceWriteTool,
    { reference, confirm }: WriteRequest,
    work: (step: Step) => Promise<Written>,
  ) {
    const digest = sha256(reference.trim());
    const key = `mcp:${digest}`;
    const run = async (transaction: Transaction) => {
      await lockTreasury(transaction);
      const replay = await this.usedReference(transaction, owner, key, tool);
      const before = replay ? null : await this.balances(transaction);
      const written = await work({
        context: {
          origin: { channel: 'MCP', integrationKeyId: owner.keyId, tool },
          transaction,
        },
        key,
        linkKey: `mcp-link:${digest}`,
        replay,
        transaction,
      });
      return this.describe(transaction, written, before);
    };
    const options = {
      isolationLevel: 'ReadCommitted',
      timeout: 15_000,
    } as const;
    if (confirm) return this.client.$transaction(run, options);
    try {
      return await this.client.$transaction(async (transaction) => {
        const outcome = await run(transaction);
        // Deferred checks would only run on commit.
        await transaction.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
        throw new PreviewRollback(
          outcome.status === 'ALREADY_REGISTERED'
            ? outcome
            : {
                ...outcome,
                status: 'PREVIEW' as const,
                eventId: null,
                financialEntryId: null,
                accounts: outcome.accounts.map((account) => ({
                  ...account,
                  // An account being created has no lasting id yet.
                  pocketId: account.isNew ? null : account.pocketId,
                })),
              },
        );
      }, options);
    } catch (error) {
      if (error instanceof PreviewRollback)
        return error.outcome as Awaited<ReturnType<typeof run>>;
      throw error;
    }
  }

  /** A reference belongs to one record, whichever tool or key used it. */
  private async usedReference(
    transaction: Transaction,
    owner: LedgerKey,
    key: string,
    tool: McpFinanceWriteTool,
  ): Promise<boolean> {
    const hash = sha256(key);
    const [event, entry] = await Promise.all([
      transaction.treasuryEvent.findUnique({
        select: { id: true },
        where: {
          actorUserId_keyHash: {
            actorUserId: owner.ownerUserId,
            keyHash: hash,
          },
        },
      }),
      transaction.financialEntry.findUnique({
        select: { id: true },
        where: {
          createdByUserId_idempotencyKeyHash: {
            createdByUserId: owner.ownerUserId,
            idempotencyKeyHash: hash,
          },
        },
      }),
    ]);
    if (tool === 'record_expense' ? event : entry)
      throw new McpWriteError(
        'Esa referencia ya se usó en otro registro. Usá una distinta.',
      );
    return Boolean(event ?? entry);
  }

  /**
   * Requires the time whenever noon could be wrong, so that repeating the same
   * request always produces the same instant.
   */
  private async moment(
    { transaction }: Step,
    { date, time }: Moment,
  ): Promise<string> {
    const now = this.now();
    const start = await opening(transaction);
    const openingDay = start && managuaDate(start.occurredAt);
    if (!time && (date === managuaDate(now) || date === openingDay))
      throw new McpWriteError(
        `Indicá también la hora (HH:MM, hora de Nicaragua) para el ${date}.`,
      );
    const instant = new Date(`${date}T${time ?? '12:00'}:00-06:00`);
    if (instant > now)
      throw new McpWriteError('La fecha y la hora no pueden ser futuras.');
    if (start && instant <= start.occurredAt)
      throw new McpWriteError(
        `Tesorería se abrió el ${managuaTime.format(start.occurredAt)}. Indicá una fecha y hora posteriores.`,
      );
    return instant.toISOString();
  }

  private async requireLiquid(transaction: Transaction, pocketId: string) {
    const pocket = await transaction.treasuryPocket.findUnique({
      include: { account: { select: { kind: true } } },
      where: { id: pocketId },
    });
    if (pocket?.account.kind === 'CARD')
      throw new McpWriteError(
        'Un gasto pagado con tarjeta se registra con record_card_movement y CARD_EXPENSE.',
      );
  }

  private async similar(
    transaction: Transaction,
    date: string,
    amount: string,
    own: { eventId?: string; financialEntryId?: string },
  ): Promise<string[]> {
    const from = new Date(`${date}T06:00:00.000Z`);
    const [entries, events] = await Promise.all([
      transaction.financialEntry.count({
        where: {
          amount,
          businessDate: new Date(`${date}T00:00:00.000Z`),
          entryType: 'EXPENSE',
          ...(own.financialEntryId
            ? { id: { not: own.financialEntryId } }
            : {}),
        },
      }),
      transaction.treasuryEvent.count({
        where: {
          kind: { in: Object.keys(cardMovements) as CardMovement[] },
          occurredAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) },
          postings: { some: { amount: { in: [amount, `-${amount}`] } } },
          ...(own.eventId ? { id: { not: own.eventId } } : {}),
        },
      }),
    ]);
    return entries + events
      ? [
          'Ya hay un registro con el mismo importe y la misma fecha. Confirmá que no sea el mismo.',
        ]
      : [];
  }

  private async balances(transaction: Transaction) {
    const totals = await transaction.treasuryPosting.groupBy({
      by: ['pocketId'],
      _sum: { amount: true },
    });
    return new Map(
      totals.map(({ pocketId, _sum }) => [
        pocketId,
        _sum.amount ? cents(_sum.amount) : 0n,
      ]),
    );
  }

  private async describe(
    transaction: Transaction,
    written: Written,
    before: Map<string, bigint> | null,
  ) {
    const [event, entry, after] = await Promise.all([
      written.eventId
        ? transaction.treasuryEvent.findUniqueOrThrow({
            include: eventInclude,
            where: { id: written.eventId },
          })
        : null,
      written.financialEntryId
        ? transaction.financialEntry.findUniqueOrThrow({
            include: { category: { select: { name: true } } },
            where: { id: written.financialEntryId },
          })
        : null,
      this.balances(transaction),
    ]);
    const warnings = [...written.warnings];
    const row = (
      pocket: {
        id: string;
        currency: TreasuryCurrency;
        account: { name: string; kind: TreasuryAccountKind };
      },
      change: bigint,
      extra: { isNew?: boolean; approved?: bigint } = {},
    ) => {
      const balance = after.get(pocket.id) ?? 0n;
      if (
        change < 0n &&
        balance < 0n &&
        ['BANK', 'CASH'].includes(pocket.account.kind)
      )
        warnings.push(`«${pocket.account.name}» quedaría en negativo.`);
      return {
        isNew: extra.isNew ?? false,
        pocketId: pocket.id as string | null,
        account: pocket.account.name,
        kind: pocket.account.kind,
        currency: pocket.currency,
        change: centsToMoney(change),
        balanceBefore: before
          ? centsToMoney(before.get(pocket.id) ?? 0n)
          : null,
        balanceAfter: centsToMoney(balance),
        balanceIfApproved:
          extra.approved === undefined
            ? null
            : centsToMoney(balance + extra.approved),
      };
    };
    const accounts = (event?.postings ?? []).map(({ pocket, amount }) =>
      row(pocket, cents(amount)),
    );
    if (event?.adjustmentPocket && event.adjustmentAmount)
      accounts.push(
        row(event.adjustmentPocket, 0n, {
          approved: cents(event.adjustmentAmount),
        }),
      );
    if (event?.kind === 'ACCOUNT_CREATED') {
      const { pockets, ...account } =
        await transaction.treasuryAccount.findUniqueOrThrow({
          include: { pockets: { orderBy: { currency: 'asc' } } },
          where: { name: event.note },
        });
      accounts.push(
        ...pockets.map((pocket) =>
          row({ ...pocket, account }, 0n, { isNew: true }),
        ),
      );
    }
    return {
      status: (before ? 'REGISTERED' : 'ALREADY_REGISTERED') as
        'ALREADY_REGISTERED' | 'PREVIEW' | 'REGISTERED',
      eventId: (event?.id ?? null) as string | null,
      financialEntryId: (entry?.id ?? null) as string | null,
      kind: event?.kind ?? 'EXPENSE',
      occurredAt: event
        ? managuaTime.format(event.occurredAt)
        : civilDate(entry!.businessDate),
      accounts,
      result: {
        // As the services recorded it: an expense, or the event's own result.
        netNio: entry
          ? centsToMoney(-cents(entry.amount))
          : (event?.resultNio?.toFixed(2) ?? '0.00'),
        exchangeDifferenceNio: event?.exchangeDifferenceNio?.toFixed(2) ?? null,
        category: entry?.category?.name ?? event?.category?.name ?? null,
      },
      warnings,
    };
  }
}

export type FinanceLedger = ReturnType<McpFinanceLedger['forKey']>;
