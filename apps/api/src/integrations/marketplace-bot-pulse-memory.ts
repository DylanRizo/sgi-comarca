import { AuthTokenService } from '../auth/infrastructure/auth-token.service.js';

/** Longer than the bot's 30-minute full pulse, so a healthy bot stays known. */
const FRESH_MS = 35 * 60 * 1000;

/**
 * What this process already knows about the last full pulse of each bot key, so
 * the frequent "is there an order for me?" question does not wake PostgreSQL
 * (the free Neon tier bills every awake minute).
 *
 * It only ever answers "nothing new". Anything else — an unknown key, a
 * restart, an old pulse or a new order — goes through full authentication and a
 * regular sync, so losing this memory costs one query, never an order. The API
 * runs as a single instance; with more, an order queued on another one would
 * wait for the next full pulse.
 */
export class MarketplaceBotPulseMemory {
  private orderRevision = 0;
  private readonly keyIdByHash = new Map<string, string>();
  private readonly quietSince = new Map<
    string,
    { at: number; revision: number }
  >();

  constructor(private readonly tokens = new AuthTokenService()) {}

  /** Read before a sync queries orders; see `recordSync`. */
  get revision(): number {
    return this.orderRevision;
  }

  /** Call after the order is committed. */
  orderQueued(): void {
    this.orderRevision += 1;
  }

  /**
   * `revision` is the value read before the sync started: an order committed
   * meanwhile leaves it behind, so the next question asks for a sync.
   */
  recordSync(
    keyId: string,
    at: Date,
    revision: number,
    ordersWaiting: boolean,
  ): void {
    if (ordersWaiting) this.quietSince.delete(keyId);
    else this.quietSince.set(keyId, { at: at.getTime(), revision });
  }

  /** Links an already authenticated key; only its hash is kept. */
  rememberKey(rawKey: string, keyId: string): void {
    const hash = this.tokens.hashValidatedToken(rawKey);
    if (hash) this.keyIdByHash.set(hash, keyId);
  }

  forgetKey(keyId: string): void {
    this.quietSince.delete(keyId);
    for (const [hash, id] of this.keyIdByHash) {
      if (id === keyId) this.keyIdByHash.delete(hash);
    }
  }

  isQuiet(rawKey: string, now: Date): boolean {
    const hash = this.tokens.hashValidatedToken(rawKey);
    const keyId = hash ? this.keyIdByHash.get(hash) : undefined;
    const quiet = keyId ? this.quietSince.get(keyId) : undefined;
    return (
      quiet !== undefined &&
      quiet.revision === this.orderRevision &&
      now.getTime() - quiet.at <= FRESH_MS
    );
  }
}
