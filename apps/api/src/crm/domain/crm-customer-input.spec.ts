import { describe, expect, it } from 'vitest';

import {
  normalizeArchiveReason,
  normalizeContactPoints,
  normalizeCreate,
  normalizeUpdate,
} from './crm-customer-input.js';
import { CrmError } from './crm.errors.js';

const channelId = '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f';

describe('CRM customer input', () => {
  it('normalizes a creation request', () => {
    const result = normalizeCreate({
      contactPoints: [
        { kind: 'PHONE', value: '8888-0000' },
        { kind: 'WHATSAPP', value: '8888 0000', label: '  Personal ' },
      ],
      displayName: '  Cliente   Demo ',
      kind: 'PERSON',
      locality: ' Managua ',
      notes: '  ',
      sourceChannelId: channelId.toUpperCase(),
    });
    expect(result.fields).toEqual({
      displayName: 'Cliente Demo',
      kind: 'PERSON',
      locality: 'Managua',
      notes: null,
      ownerUserId: null,
      sourceChannelId: channelId,
    });
    expect(result.contactPoints.map((point) => point.isPrimary)).toEqual([
      true,
      true,
    ]);
    expect(result.contactPoints[1]?.label).toBe('Personal');
    expect(result.acknowledgeDuplicates).toBe(false);
  });

  it('rejects invalid or oversized values', () => {
    const invalid = [
      { displayName: ' ', kind: 'PERSON' },
      { displayName: 'x'.repeat(161), kind: 'PERSON' },
      { displayName: 'Demo', kind: 'ROBOT' },
      { displayName: 'Demo', kind: 'PERSON', ownerUserId: 'not-a-uuid' },
      { displayName: 'Demo', kind: 'PERSON', notes: 'x'.repeat(4001) },
      {
        contactPoints: [{ id: channelId, kind: 'PHONE', value: '88880000' }],
        displayName: 'Demo',
        kind: 'PERSON',
      },
    ];
    for (const input of invalid) {
      expect(() => normalizeCreate(input as never)).toThrow(CrmError);
    }
  });

  it('settles one primary per kind and refuses exact repeats', () => {
    const points = normalizeContactPoints([
      { kind: 'EMAIL', value: 'a@example.com' },
      { isPrimary: true, kind: 'EMAIL', value: 'b@example.com' },
    ]);
    expect(points.map((point) => point.isPrimary)).toEqual([false, true]);
    expect(() =>
      normalizeContactPoints([
        { isPrimary: true, kind: 'EMAIL', value: 'a@example.com' },
        { isPrimary: true, kind: 'EMAIL', value: 'b@example.com' },
      ]),
    ).toThrow(CrmError);
    expect(() =>
      normalizeContactPoints([
        { kind: 'PHONE', value: '8888-0000' },
        { kind: 'PHONE', value: '88880000' },
      ]),
    ).toThrow(CrmError);
    expect(() =>
      normalizeContactPoints(
        Array.from({ length: 21 }, (_, index) => ({
          kind: 'PHONE',
          value: `8888${index.toString().padStart(4, '0')}`,
        })),
      ),
    ).toThrow(CrmError);
  });

  it('keeps omitted fields and clears explicit nulls on update', () => {
    const result = normalizeUpdate({
      expectedVersion: 3,
      locality: null,
      ownerUserId: null,
    });
    expect(result.changes).toEqual({ locality: null, ownerUserId: null });
    expect(result.contactPoints).toBeNull();
    expect(() => normalizeUpdate({ expectedVersion: 0 })).toThrow(CrmError);
    expect(() =>
      normalizeUpdate({ displayName: '', expectedVersion: 1 }),
    ).toThrow(CrmError);
  });

  it('requires an archive reason', () => {
    expect(normalizeArchiveReason('  Duplicada ')).toBe('Duplicada');
    expect(() => normalizeArchiveReason('  ')).toThrow(CrmError);
  });
});
