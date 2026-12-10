import { describe, expect, it } from 'vitest';

import {
  deriveRate,
  managuaDate,
  parseRate,
  rateValue,
  releaseCarryingValue,
  toNio,
} from './treasury-values.js';

describe('Treasury values', () => {
  it('uses the real debit rate and releases the booked card debt in cents', () => {
    const usd = 10_000n;
    const bookedNio = toNio(usd, parseRate('36.62'));
    const actualNio = 368_000n;
    expect(rateValue(deriveRate(actualNio, usd))).toBe('36.8');
    expect(releaseCarryingValue(usd, bookedNio, usd) - actualNio).toBe(-1_800n);
  });

  it('carries the rounded remainder until the final partial settlement', () => {
    const released = releaseCarryingValue(3n, 100n, 1n);
    expect(released).toBe(33n);
    expect(releaseCarryingValue(2n, 100n - released, 2n)).toBe(67n);
  });

  it('uses the local business date across the UTC day boundary', () => {
    expect(managuaDate(new Date('2026-02-01T05:59:59Z'))).toBe('2026-01-31');
    expect(managuaDate(new Date('2026-02-01T06:00:00Z'))).toBe('2026-02-01');
  });
});
