import { UnprocessableEntityException } from '@nestjs/common';

import { centsToMoney, maximumMoneyCents, moneyToCents } from '../common/money.js';

const rateScale = 1_000_000_000_000n;

export function invalid(message: string): never {
  throw new UnprocessableEntityException(message);
}

export function parseAmount(value: string | undefined, signed = false): bigint {
  if (value === undefined) return invalid('Indicá el monto del movimiento.');
  const negative = signed && value.startsWith('-');
  const amount = moneyToCents(negative ? value.slice(1) : value);
  if (amount === null) return invalid('Usá un monto válido con hasta dos decimales.');
  return negative ? -amount : amount;
}

export function positiveAmount(value: string | undefined): bigint {
  const amount = parseAmount(value);
  if (amount <= 0n) return invalid('El monto tiene que ser mayor que cero.');
  return amount;
}

export function moneyValue(amount: bigint): string {
  if (amount > maximumMoneyCents || amount < -maximumMoneyCents) {
    return invalid('El monto excede el rango permitido.');
  }
  return centsToMoney(amount);
}

export function parseRate(value: string | undefined): bigint {
  const match = /^(\d{1,8})(?:\.(\d{1,12}))?$/u.exec(value ?? '');
  if (!match) return invalid('Indicá un tipo de cambio válido.');
  const rate = BigInt(match[1] ?? '0') * rateScale + BigInt((match[2] ?? '').padEnd(12, '0'));
  if (rate <= 0n) return invalid('El tipo de cambio tiene que ser mayor que cero.');
  return rate;
}

function roundedDivision(value: bigint, divisor: bigint): bigint {
  if (divisor <= 0n) return invalid('La base del cálculo tiene que ser positiva.');
  const absolute = value < 0n ? -value : value;
  const rounded = (absolute + divisor / 2n) / divisor;
  return value < 0n ? -rounded : rounded;
}

export function toNio(usdCents: bigint, rate: bigint): bigint {
  return roundedDivision(usdCents * rate, rateScale);
}

export function deriveRate(nioCents: bigint, usdCents: bigint): bigint {
  return roundedDivision(nioCents * rateScale, usdCents);
}

export function rateValue(rate: bigint): string {
  const fraction = (rate % rateScale).toString().padStart(12, '0').replace(/0+$/u, '');
  return fraction ? `${rate / rateScale}.${fraction}` : String(rate / rateScale);
}

/** Preserve the carrying value exactly when all remaining principal is settled. */
export function releaseCarryingValue(principal: bigint, bookNio: bigint, settled: bigint): bigint {
  if (settled > principal || settled <= 0n) return invalid('El pago supera el saldo de la tarjeta.');
  return roundedDivision(bookNio * settled, principal);
}

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Managua',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function managuaDate(instant: Date): string {
  const fields = new Map(localDate.formatToParts(instant).map(({ type, value }) => [type, value]));
  return `${fields.get('year')}-${fields.get('month')}-${fields.get('day')}`;
}
