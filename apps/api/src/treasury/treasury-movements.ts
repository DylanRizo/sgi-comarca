import type { TreasuryMovementInput, TreasuryMovementKind } from '@sgi/contracts';

import { paymentBucket } from '../finances/payment-bucket.js';
import type { EventDraft, Posting, TreasuryPocket, TreasuryTx } from './treasury-ledger.js';
import { activeRate, balance, getPocket, opening } from './treasury-ledger.js';
import { deriveRate, invalid, managuaDate, moneyValue, parseAmount, parseRate, positiveAmount, rateValue, releaseCarryingValue, toNio } from './treasury-values.js';

type Detail = Omit<EventDraft, 'kind' | 'note' | 'occurredAt'> & {
  kind?: TreasuryMovementKind | 'ADJUSTMENT_REQUEST';
  occurredAt?: Date;
};

type MovementField = keyof Omit<TreasuryMovementInput, 'kind' | 'occurredAt' | 'note'>;
const fieldsByKind: Record<TreasuryMovementKind, readonly MovementField[]> = {
  TRANSFER: ['pocketId', 'targetPocketId', 'amount'],
  CARD_PAYMENT: ['pocketId', 'targetPocketId', 'amount', 'targetAmount', 'fee'],
  CARD_EXPENSE: ['pocketId', 'amount', 'rate', 'categoryId'],
  CARD_PURCHASE: ['pocketId', 'amount', 'rate'],
  CARD_FEE: ['pocketId', 'amount', 'rate'],
  CARD_CREDIT: ['sourceId', 'amount'],
  PERSONAL_CHARGE: ['pocketId', 'targetPocketId', 'amount', 'rate'],
  PARTNER_REIMBURSEMENT: ['pocketId', 'targetPocketId', 'amount'],
  FINANCE_ENTRY: ['pocketId', 'sourceId'],
  SALE_RECEIPT: ['sourceId', 'allocations'],
  ADJUSTMENT: ['pocketId', 'amount'],
  REFERENCE_RATE: ['rate'],
};

function isLiquid(pocket: TreasuryPocket): boolean {
  return pocket.account.kind === 'CASH' || pocket.account.kind === 'BANK';
}

function post(pocket: TreasuryPocket, amount: bigint, bookNio?: bigint): Posting {
  return { pocketId: pocket.id, amount, ...(bookNio === undefined ? {} : { bookNio }) };
}

async function currentNio(transaction: TreasuryTx, pocket: TreasuryPocket, amount: bigint, when: Date) {
  if (pocket.currency === 'NIO') return amount;
  const reference = await activeRate(transaction, when);
  if (!reference?.referenceRate) return invalid('Se requiere un tipo de cambio documentado para esa fecha.');
  return toNio(amount, parseRate(reference.referenceRate.toFixed(12)));
}

export async function adjustmentPosting(
  transaction: TreasuryTx,
  pocket: TreasuryPocket,
  amount: bigint,
  when: Date,
): Promise<Posting> {
  if (pocket.account.kind !== 'CARD' || pocket.currency !== 'USD') return post(pocket, amount);
  const previous = await balance(transaction, pocket.id);
  const debtReduction = amount < 0n && previous.principal > 0n
    ? (-amount < previous.principal ? -amount : previous.principal) : 0n;
  const released = debtReduction > 0n
    ? releaseCarryingValue(previous.principal, previous.bookNio, debtReduction) : 0n;
  const residual = amount + debtReduction;
  const residualBook = residual === 0n ? 0n : await currentNio(transaction, pocket, residual, when);
  return post(pocket, amount, residualBook - released);
}

async function transfer(transaction: TreasuryTx, input: TreasuryMovementInput): Promise<Detail> {
  const source = await getPocket(transaction, input.pocketId);
  const target = await getPocket(transaction, input.targetPocketId);
  const amount = positiveAmount(input.amount);
  if (source.id === target.id || source.currency !== target.currency || !isLiquid(target)) {
    return invalid('Elegí cuentas distintas y de la misma moneda.');
  }
  if (input.kind === 'PARTNER_REIMBURSEMENT') {
    if (source.account.kind !== 'PARTNER_RECEIVABLE' || (await balance(transaction, source.id)).principal < amount) {
      return invalid('El reembolso debe corresponder al saldo pendiente de un socio.');
    }
  } else if (!isLiquid(source)) {
    return invalid('Seleccioná una caja o banco de origen.');
  }
  return { postings: [post(source, -amount), post(target, amount)] };
}

async function cardPayment(transaction: TreasuryTx, input: TreasuryMovementInput): Promise<Detail> {
  const bank = await getPocket(transaction, input.pocketId);
  const card = await getPocket(transaction, input.targetPocketId);
  const debit = positiveAmount(input.amount);
  const settled = positiveAmount(input.targetAmount);
  const fee = input.fee === undefined ? 0n : positiveAmount(input.fee);
  if (bank.account.kind !== 'BANK' || card.account.kind !== 'CARD' ||
      (bank.currency === 'USD' && card.currency !== 'USD') ||
      (bank.currency === card.currency && debit !== settled)) {
    return invalid('Seleccioná banco y tarjeta compatibles. En la misma moneda los principales deben coincidir.');
  }
  const debt = await balance(transaction, card.id);
  if (settled > debt.principal) return invalid('El pago supera la deuda de esa moneda.');
  const released = card.currency === 'USD'
    ? releaseCarryingValue(debt.principal, debt.bookNio, settled) : undefined;
  const crossCurrency = bank.currency === 'NIO' && card.currency === 'USD';
  const realized = crossCurrency ? (released ?? 0n) - debit : 0n;
  const rate = crossCurrency ? deriveRate(debit, settled) : null;
  if (rate !== null) parseRate(rateValue(rate));
  const feeNio = fee === 0n || bank.currency === 'NIO' ? fee
    : await currentNio(transaction, bank, fee, new Date(input.occurredAt));
  return {
    postings: [post(bank, -debit - fee), post(card, -settled, released === undefined ? undefined : -released)],
    ...(rate === null ? {} : { referenceRate: rateValue(rate), exchangeDifferenceNio: moneyValue(realized) }),
    ...(realized === 0n && feeNio === 0n ? {} : { resultNio: moneyValue(realized - feeNio) }),
  };
}

async function cardCharge(transaction: TreasuryTx, input: TreasuryMovementInput): Promise<Detail> {
  const card = await getPocket(transaction, input.pocketId);
  if (card.account.kind !== 'CARD' || (card.currency === 'NIO' && input.rate !== undefined)) {
    return invalid('Seleccioná la tarjeta y usá el tipo de cambio solo para cargos en USD.');
  }
  const amount = positiveAmount(input.amount);
  const basis = card.currency === 'USD' ? toNio(amount, parseRate(input.rate)) : amount;
  const postings = [post(card, amount, card.currency === 'USD' ? basis : undefined)];
  if (input.kind === 'PERSONAL_CHARGE') {
    const partner = await getPocket(transaction, input.targetPocketId);
    if (partner.account.kind !== 'PARTNER_RECEIVABLE' || partner.currency !== card.currency) {
      return invalid('Seleccioná la cuenta por cobrar del socio en la moneda del cargo.');
    }
    return { postings: [...postings, post(partner, amount)] };
  }
  if (input.kind === 'CARD_PURCHASE') return { postings };
  const selector = input.kind === 'CARD_FEE' ? { code: 'TREASURY_BANK_FEE' }
    : input.categoryId ? { id: input.categoryId } : null;
  const category = selector ? await transaction.financialCategory.findUnique({
    where: selector,
    select: { id: true, active: true, entryType: true },
  }) : null;
  if (!category?.active || category.entryType !== 'EXPENSE') {
    return invalid('Seleccioná una categoría de gasto activa.');
  }
  return { postings, categoryId: category.id, resultNio: moneyValue(-basis) };
}

async function cardCredit(transaction: TreasuryTx, input: TreasuryMovementInput, occurredAt: Date): Promise<Detail> {
  const source = input.sourceId ? await transaction.treasuryEvent.findUnique({
    where: { id: input.sourceId },
    include: { postings: { include: { pocket: { include: { account: true } } } } },
  }) : null;
  if (!source || !['CARD_EXPENSE', 'CARD_FEE', 'CARD_PURCHASE', 'FINANCE_ENTRY'].includes(source.kind) || occurredAt < source.occurredAt) {
    return invalid('Vinculá la reversión a un cargo anterior de la tarjeta.');
  }
  const original = source.postings[0];
  if (!original || original.pocket.account.kind !== 'CARD') return invalid('El cargo no tiene una cuenta válida.');
  const { _sum } = await transaction.treasuryPosting.aggregate({
    where: { pocketId: original.pocketId, event: { sourceEventId: source.id, kind: 'CARD_CREDIT' } },
    _sum: { amount: true, bookNio: true },
  });
  const remaining = parseAmount(original.amount.toFixed(2)) + parseAmount(_sum.amount?.toFixed(2) ?? '0', true);
  const amount = positiveAmount(input.amount);
  if (amount > remaining) return invalid('El crédito supera el importe pendiente del cargo original.');
  const book = original.bookNio === null ? undefined : releaseCarryingValue(
    remaining,
    parseAmount(original.bookNio.toFixed(2)) + parseAmount(_sum.bookNio?.toFixed(2) ?? '0', true),
    amount,
  );
  return {
    sourceEventId: source.id,
    postings: [post(original.pocket, -amount, book === undefined ? undefined : -book)],
    ...(source.categoryId ? { categoryId: source.categoryId, resultNio: moneyValue(book ?? amount) } : {}),
  };
}

async function financeEntry(transaction: TreasuryTx, input: TreasuryMovementInput, occurredAt: Date): Promise<Detail> {
  const source = input.sourceId ? await transaction.financialEntry.findUnique({
    where: { id: input.sourceId },
    select: { id: true, origin: true, entryType: true, businessDate: true, amount: true, currencyCode: true, categoryId: true },
  }) : null;
  const pocket = await getPocket(transaction, input.pocketId);
  if (source?.origin !== 'OPERATIONAL' || source.currencyCode !== pocket.currency ||
      source.businessDate.toISOString().slice(0, 10) !== managuaDate(occurredAt)) {
    return invalid('Seleccioná un movimiento de Finanzas de la misma moneda y fecha.');
  }
  const amount = positiveAmount(source.amount.toFixed(2));
  if (pocket.account.kind === 'CARD' && source.entryType === 'EXPENSE') {
    return { financialEntryId: source.id, ...(source.categoryId === null ? {} : { categoryId: source.categoryId }),
      postings: [post(pocket, amount, pocket.currency === 'USD'
      ? await currentNio(transaction, pocket, amount, occurredAt) : undefined)] };
  }
  if (!isLiquid(pocket)) return invalid('Este movimiento requiere una caja o banco.');
  return { financialEntryId: source.id, postings: [post(pocket, source.entryType === 'EXPENSE' ? -amount : amount)] };
}

async function saleReceipt(transaction: TreasuryTx, input: TreasuryMovementInput, openedAt: Date, now: Date): Promise<Detail> {
  const receipt = input.sourceId ? await transaction.salePayment.findUnique({
    where: { id: input.sourceId },
    select: { id: true, currencyCode: true, paidAt: true, amount: true, methodText: true, parts: true },
  }) : null;
  if (!receipt || receipt.paidAt <= openedAt || receipt.paidAt > now) {
    return invalid('Seleccioná un recibo posterior al corte de apertura.');
  }
  const parts = receipt.parts.length ? receipt.parts : [{ position: 0, amount: receipt.amount, methodText: receipt.methodText }];
  const allocations = new Map(input.allocations?.map((part) => [part.position, part.pocketId]));
  if (parts.length !== allocations.size || allocations.size !== input.allocations?.length) {
    return invalid('Asigná una cuenta a cada partida del recibo.');
  }
  const postings = new Map<string, Posting>();
  for (const part of parts) {
    const pocket = await getPocket(transaction, allocations.get(part.position));
    const bucket = paymentBucket(part.methodText);
    if (!isLiquid(pocket) || pocket.currency !== receipt.currencyCode ||
        (bucket === 'cash' && pocket.account.kind !== 'CASH') ||
        (bucket === 'digital' && pocket.account.kind !== 'BANK')) {
      return invalid('Cada partida necesita una cuenta compatible con su moneda y método.');
    }
    const amount = positiveAmount(part.amount.toFixed(2));
    postings.set(pocket.id, post(pocket, amount + (postings.get(pocket.id)?.amount ?? 0n)));
  }
  return { salePaymentId: receipt.id, occurredAt: receipt.paidAt, postings: [...postings.values()] };
}

export async function prepareMovement(
  transaction: TreasuryTx,
  input: TreasuryMovementInput,
  now: Date,
  requireApproval = false,
): Promise<EventDraft> {
  const note = input.note.trim();
  const occurredAt = new Date(input.occurredAt);
  const fields = fieldsByKind[input.kind];
  if (!note || !fields || !Number.isFinite(occurredAt.getTime()) || occurredAt > now ||
      Object.keys(input).some((field) => !['kind', 'occurredAt', 'note', ...fields].includes(field) &&
        input[field as keyof TreasuryMovementInput] !== undefined)) {
    return invalid('Revisá la fecha, el motivo y los campos del movimiento.');
  }
  const event = { kind: input.kind, note, occurredAt };
  if (input.kind === 'REFERENCE_RATE') return { ...event, referenceRate: rateValue(parseRate(input.rate)) };
  const start = await opening(transaction);
  if (!start || occurredAt <= start.occurredAt) return invalid('Registrá un movimiento posterior al corte de apertura.');
  let detail: Detail;
  switch (input.kind) {
    case 'TRANSFER':
    case 'PARTNER_REIMBURSEMENT':
      detail = await transfer(transaction, input);
      break;
    case 'CARD_PAYMENT':
      detail = await cardPayment(transaction, input);
      break;
    case 'CARD_EXPENSE':
    case 'CARD_PURCHASE':
    case 'CARD_FEE':
    case 'PERSONAL_CHARGE':
      detail = await cardCharge(transaction, input);
      break;
    case 'CARD_CREDIT':
      detail = await cardCredit(transaction, input, occurredAt);
      break;
    case 'FINANCE_ENTRY':
      detail = await financeEntry(transaction, input, occurredAt);
      break;
    case 'SALE_RECEIPT':
      detail = await saleReceipt(transaction, input, start.occurredAt, now);
      break;
    case 'ADJUSTMENT': {
      const pocket = await getPocket(transaction, input.pocketId);
      const amount = parseAmount(input.amount, true);
      if (amount === 0n) return invalid('El ajuste debe ser distinto de cero.');
      const nio = await currentNio(transaction, pocket, amount, occurredAt);
      detail = requireApproval || nio > 20_000n || nio < -20_000n
        ? { kind: 'ADJUSTMENT_REQUEST', adjustmentPocketId: pocket.id, adjustmentAmount: moneyValue(amount) }
        : { postings: [await adjustmentPosting(transaction, pocket, amount, occurredAt)] };
      break;
    }
  }
  return { ...event, ...detail };
}
