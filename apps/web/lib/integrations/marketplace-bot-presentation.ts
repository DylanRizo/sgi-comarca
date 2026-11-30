import type {
  MarketplaceBotAccountSnapshot,
  MarketplaceBotInstanceView,
  MarketplaceBotLeadProduct,
  MarketplaceBotQueueItem,
} from '@sgi/contracts';

export type BotStageTab = 'alerts' | 'leads' | 'listings' | 'queue' | 'worker';

export type BotTrayTab = 'alerts' | 'commands' | 'leads' | 'listings' | 'queue';

export type BotLeadsSubtab = 'chats' | 'conversion';

export type BotBadgeTone = 'cancelled' | 'completed' | 'transit' | 'warning';

export interface BotQueueProgress {
  approvedPct: number;
  blockedPct: number;
  plannedPct: number;
}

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
  inStockListingsCount: number;
  outOfStockListingsCount: number;
  totalClicks14d: number;
  conversionPer100Clicks: number | null;
  focusProductsCount: number;
  topProducts: readonly MarketplaceBotLeadProduct[];
  inFlightCommandsCount: number;
  queueProgress: BotQueueProgress;
}

/**
 * Keeps the lower operational tray synchronized when the user clicks an upper
 * KPI tab, without discarding the active tray when inspecting Worker/Accounts.
 */
export function resolveTrayTabForStage(
  stage: BotStageTab,
  currentTray: BotTrayTab,
  alertsCount: number,
): BotTrayTab {
  if (stage === 'leads') return 'leads';
  if (stage === 'queue') return 'queue';
  if (stage === 'listings') return 'listings';
  if (stage === 'alerts') return alertsCount > 0 ? 'alerts' : 'commands';
  return currentTray;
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
  if (item.status === 'blocked' || item.status === 'failed') return 'cancelled';
  if (item.approved || item.status === 'published') return 'completed';
  return 'warning';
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
 * Derives every summary counter and bar ratio displayed by the Bot Marketplace
 * header, KPI tabs, and contextual stages from a single bot instance snapshot.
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

  const plannedCount = queue.summary.planned ?? 0;
  const approvedCount =
    (queue.summary.approved ?? 0) + (queue.summary.queued ?? 0);
  const publishedCount = queue.summary.published ?? 0;
  const blockedOrFailedCount =
    (queue.summary.blocked ?? 0) + (queue.summary.failed ?? 0);

  const unapprovedQueueIds = queue.upcoming
    .filter((item) => !item.approved && item.status === 'planned')
    .map((item) => item.id);

  let inStockListingsCount = 0;
  let outOfStockListingsCount = 0;
  let actionableListingsCount = 0;
  for (const item of listings.items) {
    const status = item.status.trim().toLowerCase();
    if (status === 'in_stock' || status === 'active') inStockListingsCount += 1;
    else if (status === 'out_of_stock') outOfStockListingsCount += 1;
    if (item.executable || item.pendingAction) actionableListingsCount += 1;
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

  const upcomingTotal = queue.upcoming.length;
  let upcomingApproved = 0;
  let upcomingPlanned = 0;
  let upcomingBlocked = 0;
  for (const item of queue.upcoming) {
    if (item.status === 'blocked' || item.status === 'failed') {
      upcomingBlocked += 1;
    } else if (item.approved || item.status === 'running') {
      upcomingApproved += 1;
    } else {
      upcomingPlanned += 1;
    }
  }

  const queueProgress: BotQueueProgress =
    upcomingTotal === 0
      ? { approvedPct: 0, blockedPct: 0, plannedPct: 0 }
      : {
          approvedPct: Math.round((upcomingApproved / upcomingTotal) * 100),
          blockedPct: Math.round((upcomingBlocked / upcomingTotal) * 100),
          plannedPct: Math.round((upcomingPlanned / upcomingTotal) * 100),
        };

  return {
    actionableListingsCount: Math.max(
      listings.actionable,
      actionableListingsCount,
    ),
    activeAccounts,
    approvedCount,
    blockedOrFailedCount,
    conversionPer100Clicks,
    dailyLimitTotal,
    focusProductsCount,
    inFlightCommandsCount,
    inStockListingsCount,
    outOfStockListingsCount,
    plannedCount,
    publishedCount,
    publishedTodayTotal,
    queueProgress,
    topProducts,
    totalAccounts: accounts.length,
    totalClicks14d,
    unapprovedQueueIds,
  };
}
