import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startVisiblePolling } from './visible-polling.js';

function fakePage(initial: DocumentVisibilityState = 'visible') {
  const listeners = new Set<() => void>();
  return {
    addEventListener: (_type: 'visibilitychange', listener: () => void) =>
      void listeners.add(listener),
    listeners,
    removeEventListener: (_type: 'visibilitychange', listener: () => void) =>
      void listeners.delete(listener),
    show(state: DocumentVisibilityState) {
      this.visibilityState = state;
      for (const listener of listeners) listener();
    },
    visibilityState: initial,
  };
}

describe('startVisiblePolling', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('polls while visible and stops in the background', () => {
    const page = fakePage();
    const onTick = vi.fn();
    startVisiblePolling(page, onTick, 60_000);
    vi.advanceTimersByTime(120_000);
    expect(onTick).toHaveBeenCalledTimes(2);

    page.show('hidden');
    vi.advanceTimersByTime(3_600_000);
    expect(onTick).toHaveBeenCalledTimes(2);

    page.show('visible');
    expect(onTick).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(60_000);
    expect(onTick).toHaveBeenCalledTimes(4);
  });

  it('does not refresh early after a quick tab switch', () => {
    const page = fakePage();
    const onTick = vi.fn();
    startVisiblePolling(page, onTick, 60_000);
    vi.advanceTimersByTime(10_000);
    page.show('hidden');
    page.show('visible');
    expect(onTick).not.toHaveBeenCalled();
  });

  it('stays quiet when opened in the background and cleans up', () => {
    const page = fakePage('hidden');
    const onTick = vi.fn();
    const stop = startVisiblePolling(page, onTick, 60_000);
    vi.advanceTimersByTime(600_000);
    expect(onTick).not.toHaveBeenCalled();
    page.show('visible');
    stop();
    vi.advanceTimersByTime(600_000);
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(page.listeners.size).toBe(0);
  });
});
