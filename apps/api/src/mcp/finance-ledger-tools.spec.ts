import { describe, expect, it } from 'vitest';

import { hasCardNumber } from './finance-ledger-tools.js';

describe('hasCardNumber', () => {
  it.each([
    'Tarjeta 4000000000000002',
    '4000 0000 0000 0002',
    '4000-0000-0000-0002',
    'Pago 2026-08-05 4000 0000 0000 0002 confirmado',
  ])('finds one in %s', (value) => {
    expect(hasCardNumber(value)).toBe(true);
  });

  it.each([
    'Factura 1234567 del 2026-08-05 por 120.50',
    'Tarjeta terminada en 0002',
    '4000 0000 0000 0003',
    'VTA-000000001',
  ])('leaves %s alone', (value) => {
    expect(hasCardNumber(value)).toBe(false);
  });
});
