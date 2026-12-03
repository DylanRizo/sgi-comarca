import type {
  MarketplaceBotAccountSnapshot,
  MarketplaceBotInstanceView,
  MarketplaceBotLeadProduct,
  MarketplaceBotListing,
  MarketplaceBotListingAction,
  MarketplaceBotQueueItem,
} from '@sgi/contracts';

export type BotConsoleTab = 'commands' | 'leads' | 'listings' | 'queue';

export type BotLeadsSubtab = 'chats' | 'conversion';

export type BotBadgeTone = 'cancelled' | 'completed' | 'transit' | 'warning';

export type BotActionEmphasis = 'danger' | 'primary' | undefined;

export interface BotOverviewMetrics {
  activeAccounts: number;
  totalAccounts: number;
  publishedTodayTotal: number;
  dailyLimitTotal: number | null;
  plannedCount: number;
  approvedCount: number;
  publishedCount: number;
  blockedOrFailedCount: number;
  unapprovedQueueIds: readonly string[];
  actionableListingsCount: number;
  listedActionableCount: number;
  inStockListingsCount: number;
  outOfStockListingsCount: number;
  totalClicks14d: number;
  conversionPer100Clicks: number | null;
  focusProductsCount: number;
  topProducts: readonly MarketplaceBotLeadProduct[];
  inFlightCommandsCount: number;
}

/** Clamps quota fill percentage for daily/weekly account progress meters. */
export function computeQuotaPercent(
  used: number,
  limit: number | null,
): number | null {
  if (limit === null || limit <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((used / limit) * 100)));
}

/** Semantic status tone used by queue status pills. */
export function resolveQueueStatusTone(
  item: MarketplaceBotQueueItem,
): BotBadgeTone {
  if (item.status === 'running') return 'transit';
  if (
    item.status === 'blocked' ||
    item.status === 'failed' ||
    item.status === 'cancelled'
  ) {
    return 'cancelled';
  }
  if (item.status === 'retry') return 'warning';
  if (item.approved || item.status === 'published') return 'completed';
  return 'warning';
}

/**
 * Determines visual emphasis for a listing action button: `delete` always keeps
 * destructive emphasis, while non-destructive actions are promoted to primary
 * only when they match the bot's executable recommendation.
 */
export function resolveListingActionEmphasis(
  listing: MarketplaceBotListing,
  action: MarketplaceBotListingAction,
): BotActionEmphasis {
  if (action === 'delete') return 'danger';
  if (
    listing.executable &&
    listing.recommendation.trim().toLowerCase() === action
  ) {
    return 'primary';
  }
  return undefined;
}

function sumOptionalDailyLimits(
  accounts: readonly MarketplaceBotAccountSnapshot[],
): number | null {
  let sum = 0;
  let hasAnyLimit = false;
  for (const account of accounts) {
    if (account.dailyLimit !== null && account.dailyLimit > 0) {
      sum += account.dailyLimit;
      hasAnyLimit = true;
    }
  }
  return hasAnyLimit ? sum : null;
}

/**
 * Derives every summary counter displayed by the Bot Marketplace header,
 * top health ribbon, main console tabs, and right status rail.
 */
export function summarizeBotOverview(
  instance: MarketplaceBotInstanceView,
): BotOverviewMetrics {
  const { accounts, leads, listings, queue } = instance.snapshot;

  const activeAccounts = accounts.filter(
    (account) => !account.pausedUntil,
  ).length;
  const publishedTodayTotal = accounts.reduce(
    (acc, account) => acc + account.publishedToday,
    0,
  );
  const dailyLimitTotal = sumOptionalDailyLimits(accounts);

  const unapprovedQueueIds = queue.upcoming
    .filter((item) => !item.approved && item.status === 'planned')
    .map((item) => item.id);
  const plannedCount = Math.max(
    queue.summary.planned ?? 0,
    unapprovedQueueIds.length,
  );
  const approvedCount =
    (queue.summary.approved ?? 0) + (queue.summary.queued ?? 0);
  const publishedCount = queue.summary.published ?? 0;
  const blockedOrFailedCount =
    (queue.summary.blocked ?? 0) + (queue.summary.failed ?? 0);

  let inStockListingsCount = 0;
  let outOfStockListingsCount = 0;
  let listedActionableCount = 0;
  for (const item of listings.items) {
    const status = item.status.trim().toLowerCase();
    if (status === 'in_stock' || status === 'active') inStockListingsCount += 1;
    else if (status === 'out_of_stock') outOfStockListingsCount += 1;
    if (item.executable || item.pendingAction) listedActionableCount += 1;
  }

  const totalClicks14d = leads.products.reduce(
    (acc, product) => acc + product.clicks14d,
    0,
  );
  const conversionPer100Clicks =
    totalClicks14d > 0
      ? Number(((leads.total14d / totalClicks14d) * 100).toFixed(1))
      : null;

  const focusProductsCount = leads.products.filter(
    (product) => product.focus,
  ).length;

  const topProducts = [...leads.products]
    .sort((left, right) => {
      if (right.leads14d !== left.leads14d) {
        return right.leads14d - left.leads14d;
      }
      return right.clicks14d - left.clicks14d;
    })
    .slice(0, 3);

  const inFlightCommandsCount = instance.commands.filter(
    (cmd) => cmd.status === 'PENDING' || cmd.status === 'DISPATCHED',
  ).length;

  return {
    actionableListingsCount: Math.max(
      listings.actionable,
      listedActionableCount,
    ),
    activeAccounts,
    approvedCount,
    blockedOrFailedCount,
    conversionPer100Clicks,
    dailyLimitTotal,
    focusProductsCount,
    inFlightCommandsCount,
    inStockListingsCount,
    listedActionableCount,
    outOfStockListingsCount,
    plannedCount,
    publishedCount,
    publishedTodayTotal,
    topProducts,
    totalAccounts: accounts.length,
    totalClicks14d,
    unapprovedQueueIds,
  };
}
