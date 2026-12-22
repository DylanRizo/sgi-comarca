export interface VisibilitySource {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Calls `onTick` every `intervalMs` only while the page is visible, and once on
 * return if the data is already older than that. A forgotten background tab
 * would otherwise keep the free Render and Neon instances awake all month.
 */
export function startVisiblePolling(
  source: VisibilitySource,
  onTick: () => void,
  intervalMs: number,
): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastTickAt = Date.now();

  const tick = () => {
    lastTickAt = Date.now();
    onTick();
  };
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const sync = () => {
    stop();
    if (source.visibilityState !== 'visible') return;
    if (Date.now() - lastTickAt >= intervalMs) tick();
    timer = setInterval(tick, intervalMs);
  };

  sync();
  source.addEventListener('visibilitychange', sync);
  return () => {
    stop();
    source.removeEventListener('visibilitychange', sync);
  };
}
