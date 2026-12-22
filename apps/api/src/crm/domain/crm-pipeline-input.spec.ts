import { describe, expect, it } from 'vitest';

import {
  normalizeFollowUpCreate,
  normalizeInteraction,
  normalizeOpportunityCreate,
  normalizeOpportunityUpdate,
  optionalBusinessDate,
  optionalMoney,
  requireInstant,
} from './crm-pipeline-input.js';
import { CrmError } from './crm.errors.js';

const customerId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';

describe('CRM pipeline input', () => {
  it('canonicalizes money and rejects negative or over-scaled amounts', () => {
    expect(optionalMoney('1500.5')).toBe('1500.50');
    expect(optionalMoney('0')).toBe('0.00');
    expect(optionalMoney(null)).toBeNull();
    for (const value of ['-1', '1.234', '1e3', 12]) {
      expect(() => optionalMoney(value)).toThrow(CrmError);
    }
  });

  it('accepts only real business dates and explicit-offset instants', () => {
    expect(optionalBusinessDate('2027-02-28')).toBe('2027-02-28');
    expect(() => optionalBusinessDate('2027-02-30')).toThrow(CrmError);
    expect(() => optionalBusinessDate('27-02-01')).toThrow(CrmError);
    expect(requireInstant('2026-12-17T12:00:00-06:00').toISOString()).toBe(
      '2026-12-17T18:00:00.000Z',
    );
    expect(() => requireInstant('2026-12-17T12:00:00')).toThrow(CrmError);
    expect(() => requireInstant('1990-01-01T00:00:00Z')).toThrow(CrmError);
  });

  it('normalizes opportunity requests', () => {
    expect(
      normalizeOpportunityCreate({
        customerId: customerId.toUpperCase(),
        title: '  Juego   de sala ',
      }),
    ).toEqual({
      customerId,
      estimatedAmount: null,
      expectedCloseDate: null,
      ownerUserId: null,
      stageId: null,
      title: 'Juego de sala',
    });
    expect(
      normalizeOpportunityUpdate({ estimatedAmount: null, expectedVersion: 2 }),
    ).toEqual({ changes: { estimatedAmount: null }, expectedVersion: 2 });
    expect(() =>
      normalizeOpportunityCreate({ customerId, title: ' ' }),
    ).toThrow(CrmError);
  });

  it('keeps notes internal and other interactions directional', () => {
    expect(
      normalizeInteraction({
        direction: 'INTERNAL',
        kind: 'NOTE',
        summary: ' línea uno\r\nlínea dos ',
      }),
    ).toMatchObject({ occurredAt: null, summary: 'línea uno\nlínea dos' });
    expect(() =>
      normalizeInteraction({
        direction: 'INBOUND',
        kind: 'NOTE',
        summary: 'x',
      }),
    ).toThrow(CrmError);
    expect(() =>
      normalizeInteraction({
        direction: 'INTERNAL',
        kind: 'WHATSAPP',
        summary: 'x',
      }),
    ).toThrow(CrmError);
    expect(() =>
      normalizeInteraction({
        direction: 'OUTBOUND',
        kind: 'CALL',
        summary: 'x'.repeat(2001),
      }),
    ).toThrow(CrmError);
  });

  it('requires a due instant for follow-ups', () => {
    expect(
      normalizeFollowUpCreate({
        customerId,
        dueAt: '2027-01-05T09:00:00-06:00',
        title: 'Llamar',
      }).dueAt.toISOString(),
    ).toBe('2027-01-05T15:00:00.000Z');
    expect(() =>
      normalizeFollowUpCreate({ customerId, dueAt: 'mañana', title: 'Llamar' }),
    ).toThrow(CrmError);
  });
});
