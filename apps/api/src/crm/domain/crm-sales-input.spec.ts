import { describe, expect, it } from 'vitest';

import {
  normalizeInterestCreate,
  normalizeRevokeReason,
  normalizeSaleLink,
  optionalQuantity,
} from './crm-sales-input.js';
import { CrmError } from './crm.errors.js';

const customerId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';
const productId = '7a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d';

describe('CRM sales input', () => {
  it('requires a reason for a manual link and for a revocation', () => {
    expect(
      normalizeSaleLink({
        customerId: customerId.toUpperCase(),
        note: '  Pagó en caja  ',
      }),
    ).toEqual({ customerId, note: 'Pagó en caja', opportunityId: null });
    expect(() => normalizeSaleLink({ customerId, note: '   ' })).toThrow(
      CrmError,
    );
    expect(() =>
      normalizeSaleLink({ customerId, note: 'x'.repeat(301) }),
    ).toThrow(CrmError);
    expect(normalizeRevokeReason(' Otro cliente ')).toBe('Otro cliente');
    expect(() => normalizeRevokeReason(undefined)).toThrow(CrmError);
  });

  it('canonicalizes positive quantities of up to four decimals', () => {
    expect(optionalQuantity('2.50')).toBe('2.5');
    expect(optionalQuantity(' 3 ')).toBe('3');
    expect(optionalQuantity('')).toBeNull();
    expect(optionalQuantity(null)).toBeNull();
    for (const value of ['0', '-1', '1.23456', '1e3', 2]) {
      expect(() => optionalQuantity(value)).toThrow(CrmError);
    }
  });

  it('accepts only known interest kinds and bounded variants', () => {
    expect(
      normalizeInterestCreate({
        customerId,
        kind: 'WAITLIST',
        productId,
        variantNote: ' Color nogal ',
      }),
    ).toEqual({
      customerId,
      kind: 'WAITLIST',
      opportunityId: null,
      productId,
      quantity: null,
      variantNote: 'Color nogal',
    });
    expect(() =>
      normalizeInterestCreate({
        customerId,
        kind: 'RESERVA' as never,
        productId,
      }),
    ).toThrow(CrmError);
    expect(() =>
      normalizeInterestCreate({
        customerId,
        kind: 'INTEREST',
        productId,
        variantNote: 'x'.repeat(161),
      }),
    ).toThrow(CrmError);
  });
});
