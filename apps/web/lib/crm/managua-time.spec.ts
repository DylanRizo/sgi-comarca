import { describe, expect, it } from 'vitest';

import {
  daysSince,
  followUpBucket,
  managuaDay,
  managuaInstant,
  managuaTime,
} from './managua-time';

describe('Managua time helpers', () => {
  it('converts wall-clock Managua time to UTC and back', () => {
    expect(managuaInstant('2026-12-17', '09:30')).toBe(
      '2026-12-17T15:30:00.000Z',
    );
    const instant = new Date('2026-12-18T02:00:00Z');
    expect(managuaDay(instant)).toBe('2026-12-17');
    expect(managuaTime(instant)).toBe('20:00');
    expect(managuaInstant('2026-13-01', '09:00')).toBeNull();
    expect(managuaInstant('2026-12-17', '9:00')).toBeNull();
  });

  it('buckets follow-ups by Managua calendar day', () => {
    const now = new Date('2026-12-17T18:00:00Z'); // 12:00 in Managua
    expect(followUpBucket('2026-12-17T15:00:00Z', now)).toBe('overdue');
    expect(followUpBucket('2026-12-18T05:00:00Z', now)).toBe('today');
    expect(followUpBucket('2026-12-24T15:00:00Z', now)).toBe('week');
    expect(followUpBucket('2026-12-25T15:00:00Z', now)).toBe('later');
  });

  it('counts whole days in a stage', () => {
    const now = new Date('2026-12-17T18:00:00Z');
    expect(daysSince('2026-12-15T17:00:00Z', now)).toBe(2);
    expect(daysSince('2026-12-18T00:00:00Z', now)).toBe(0);
  });
});
