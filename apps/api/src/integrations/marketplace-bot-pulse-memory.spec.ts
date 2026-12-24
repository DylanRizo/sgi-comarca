import { describe, expect, it } from 'vitest';

import { MarketplaceBotPulseMemory } from './marketplace-bot-pulse-memory.js';

const rawKey = 'k'.repeat(43);
const syncedAt = new Date('2026-12-23T18:00:00.000Z');
const after = (minutes: number) =>
  new Date(syncedAt.getTime() + minutes * 60_000);

function quietMemory() {
  const memory = new MarketplaceBotPulseMemory();
  memory.recordSync('key-1', syncedAt, memory.revision, false);
  memory.rememberKey(rawKey, 'key-1');
  return memory;
}

describe('MarketplaceBotPulseMemory', () => {
  it('knows nothing until a full pulse links the key', () => {
    const memory = new MarketplaceBotPulseMemory();
    expect(memory.isQuiet(rawKey, syncedAt)).toBe(false);
    memory.rememberKey(rawKey, 'key-1');
    expect(memory.isQuiet(rawKey, syncedAt)).toBe(false);
  });

  it('stays quiet between 30-minute pulses and expires afterwards', () => {
    const memory = quietMemory();
    expect(memory.isQuiet(rawKey, after(31))).toBe(true);
    expect(memory.isQuiet(rawKey, after(36))).toBe(false);
    expect(memory.isQuiet('z'.repeat(43), after(1))).toBe(false);
  });

  it('asks for a sync after an order, even one committed mid-sync', () => {
    const memory = quietMemory();
    memory.orderQueued();
    expect(memory.isQuiet(rawKey, after(1))).toBe(false);

    const revision = memory.revision;
    memory.orderQueued();
    memory.recordSync('key-1', after(2), revision, false);
    expect(memory.isQuiet(rawKey, after(3))).toBe(false);

    memory.recordSync('key-1', after(4), memory.revision, false);
    expect(memory.isQuiet(rawKey, after(5))).toBe(true);
  });

  it('asks again while orders are still waiting', () => {
    const memory = quietMemory();
    memory.recordSync('key-1', after(1), memory.revision, true);
    expect(memory.isQuiet(rawKey, after(2))).toBe(false);
  });

  it('forgets a revoked key', () => {
    const memory = quietMemory();
    memory.forgetKey('key-1');
    expect(memory.isQuiet(rawKey, after(1))).toBe(false);
  });
});
