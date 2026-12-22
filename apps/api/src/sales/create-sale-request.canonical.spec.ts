import type { CreateSaleRequest } from '@sgi/contracts';
import { describe, expect, it } from 'vitest';

import {
  canonicalCreateSaleRequest,
  createSaleRequestHash,
} from './create-sale-request.canonical.js';
import { SaleError } from './sale.errors.js';

const productId = '00000000-0000-4000-8000-000000000001';
const warehouseId = '00000000-0000-4000-8000-000000000002';

function request(
  overrides: Partial<CreateSaleRequest> = {},
): CreateSaleRequest {
  return {
    businessDate: '2026-08-27',
    items: [{ productId, warehouseId, quantity: '2.5000', unitPrice: '10.00' }],
    status: 'IN_TRANSIT',
    ...overrides,
  };
}

describe('canonicalCreateSaleRequest', () => {
  it('normalizes quantities, prices, shipping, and uuid case', () => {
    const canonical = canonicalCreateSaleRequest(
      request({
        items: [
          {
            productId: productId.toUpperCase(),
            warehouseId,
            quantity: '2.5000',
            unitPrice: '10',
          },
        ],
      }),
    );
    const parsed = JSON.parse(canonical);
    expect(parsed.items[0].productId).toBe(productId);
    expect(parsed.items[0].quantity).toBe('2.5');
    expect(parsed.items[0].unitPrice).toBe('10.00');
    expect(parsed.shippingAmount).toBe('0.00');
    expect(parsed.sellerUserId).toBeNull();
  });

  it('is stable regardless of equivalent decimal spelling', () => {
    const a = createSaleRequestHash(
      request({
        items: [{ productId, warehouseId, quantity: '2.5', unitPrice: '10' }],
      }),
    );
    const b = createSaleRequestHash(
      request({
        items: [
          { productId, warehouseId, quantity: '2.5000', unitPrice: '10.00' },
        ],
      }),
    );
    expect(a).toBe(b);
  });

  it('preserves item order as a semantic ordinal', () => {
    const secondProduct = '00000000-0000-4000-8000-000000000003';
    const forward = createSaleRequestHash(
      request({
        items: [
          { productId, warehouseId, quantity: '1', unitPrice: '1.00' },
          {
            productId: secondProduct,
            warehouseId,
            quantity: '1',
            unitPrice: '1.00',
          },
        ],
      }),
    );
    const reversed = createSaleRequestHash(
      request({
        items: [
          {
            productId: secondProduct,
            warehouseId,
            quantity: '1',
            unitPrice: '1.00',
          },
          { productId, warehouseId, quantity: '1', unitPrice: '1.00' },
        ],
      }),
    );
    expect(forward).not.toBe(reversed);
  });

  it('distinguishes omitted price from an explicit value', () => {
    const withPrice = createSaleRequestHash(request());
    const withoutPrice = createSaleRequestHash(
      request({ items: [{ productId, warehouseId, quantity: '2.5000' }] }),
    );
    expect(withPrice).not.toBe(withoutPrice);
  });

  it('treats a different delivery address as a different sale', () => {
    // The whole point of putting logistics in the hash: replaying one key with
    // the cart unchanged but the address rewritten must be refused, not
    // silently answered with the original order.
    expect(
      createSaleRequestHash(request({ deliveryPlace: 'Reparto San Juan' })),
    ).not.toBe(
      createSaleRequestHash(request({ deliveryPlace: 'Altamira, casa 12' })),
    );
  });

  it('separates each logistics field from the others', () => {
    const base = createSaleRequestHash(request());
    for (const field of [
      'salesChannelText',
      'delivererText',
      'deliveryPlace',
      'paymentMethodText',
      'observations',
    ] as const) {
      expect(createSaleRequestHash(request({ [field]: 'valor' }))).not.toBe(
        base,
      );
    }
  });

  it('reads blank, whitespace and omitted as the same intent', () => {
    // An operator who tabs through a field and leaves a space has not changed
    // the order, so a retry must not look like a new one.
    const omitted = createSaleRequestHash(request());
    expect(createSaleRequestHash(request({ delivererText: '' }))).toBe(omitted);
    expect(createSaleRequestHash(request({ delivererText: '   ' }))).toBe(
      omitted,
    );
    expect(createSaleRequestHash(request({ delivererText: ' Jean ' }))).toBe(
      createSaleRequestHash(request({ delivererText: 'Jean' })),
    );
  });

  it('canonicalises a departure instant so equivalent offsets agree', () => {
    expect(
      createSaleRequestHash(
        request({ departureAt: '2026-08-27T15:00:00.000Z' }),
      ),
    ).toBe(
      createSaleRequestHash(
        request({ departureAt: '2026-08-27T09:00:00-06:00' }),
      ),
    );
  });

  it('rejects an unparseable departure instant', () => {
    expect(() =>
      canonicalCreateSaleRequest(request({ departureAt: 'ayer por la tarde' })),
    ).toThrow(SaleError);
  });

  it('keeps the pre-CRM hash when no CRM customer is sent', () => {
    // Pinned from the canonical form before ADR-027 CRM-3: existing
    // idempotency keys must replay unchanged.
    expect(createSaleRequestHash(request())).toBe(
      '544527a1019000c4949b534d08be4507e3c835b79b86948bcc730895c322def9',
    );
    expect(
      JSON.parse(canonicalCreateSaleRequest(request())),
    ).not.toHaveProperty('crmCustomerId');
  });

  it('binds a CRM customer and opportunity into the intent when sent', () => {
    const customerId = '00000000-0000-4000-8000-0000000000aa';
    const opportunityId = '00000000-0000-4000-8000-0000000000bb';
    const withCustomer = JSON.parse(
      canonicalCreateSaleRequest(
        request({ crmCustomerId: customerId.toUpperCase() }),
      ),
    );
    expect(withCustomer.crmCustomerId).toBe(customerId);
    expect(withCustomer.crmOpportunityId).toBeNull();
    const base = createSaleRequestHash(request());
    const customer = createSaleRequestHash(
      request({ crmCustomerId: customerId }),
    );
    const opportunity = createSaleRequestHash(
      request({ crmCustomerId: customerId, crmOpportunityId: opportunityId }),
    );
    expect(new Set([base, customer, opportunity]).size).toBe(3);
    expect(() =>
      canonicalCreateSaleRequest(request({ crmOpportunityId: opportunityId })),
    ).toThrow(SaleError);
    expect(() =>
      canonicalCreateSaleRequest(request({ crmCustomerId: 'cliente' })),
    ).toThrow(SaleError);
  });

  it('produces a lowercase 64-char sha-256', () => {
    expect(createSaleRequestHash(request())).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('rejects malformed dates, statuses, ids, and empty items', () => {
    expect(() =>
      canonicalCreateSaleRequest(request({ businessDate: '2026/08/27' })),
    ).toThrow(SaleError);
    expect(() => canonicalCreateSaleRequest(request({ items: [] }))).toThrow(
      SaleError,
    );
    expect(() =>
      canonicalCreateSaleRequest(
        request({
          items: [{ productId: 'not-a-uuid', warehouseId, quantity: '1' }],
        }),
      ),
    ).toThrow(SaleError);
    expect(() =>
      canonicalCreateSaleRequest(
        request({ items: [{ productId, warehouseId, quantity: '0' }] }),
      ),
    ).toThrow(SaleError);
  });
});
