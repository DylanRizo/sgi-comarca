import type {
  MarketplaceBotInstanceView,
  MarketplaceBotListing,
  MarketplaceBotQueueItem,
} from '@sgi/contracts';
import { describe, expect, it } from 'vitest';

import {
  computeQuotaPercent,
  resolveListingActionEmphasis,
  resolveQueueStatusTone,
  summarizeBotOverview,
} from './marketplace-bot-presentation.js';

function makeInstance(): MarketplaceBotInstanceView {
  return {
    botVersion: '2.4.1',
    commands: [
      {
        completedAt: null,
        createdAt: '2026-11-30T10:40:00Z',
        createdByName: 'Dylan',
        dispatchedAt: '2026-11-30T10:41:00Z',
        id: 'cmd-1',
        payload: { account: null, type: 'REQUEST_SCAN' },
        resultDetail: null,
        status: 'DISPATCHED',
        type: 'REQUEST_SCAN',
      },
      {
        completedAt: '2026-11-30T09:15:00Z',
        createdAt: '2026-11-30T09:14:00Z',
        createdByName: 'Dylan',
        dispatchedAt: '2026-11-30T09:14:30Z',
        id: 'cmd-2',
        payload: { type: 'SYNC_SGI_CATALOG' },
        resultDetail: 'OK',
        status: 'COMPLETED',
        type: 'SYNC_SGI_CATALOG',
      },
    ],
    connection: 'ONLINE',
    id: 'inst-1',
    instanceName: 'PC Tienda Principal',
    lastHeartbeatAt: '2026-11-30T10:42:00Z',
    snapshot: {
      accounts: [
        {
          dailyLimit: 3,
          displayName: 'Dylan Steven',
          key: 'dylan_main',
          lastScanAt: '2026-11-30T10:25:00Z',
          pauseReason: null,
          pausedUntil: null,
          publishedToday: 2,
          publishedWeek: 11,
          status: 'active',
          weeklyLimit: 18,
        },
        {
          dailyLimit: 3,
          displayName: 'La Comarca Sport',
          key: 'comarca_alt',
          lastScanAt: '2026-11-30T10:12:00Z',
          pauseReason: 'Límite diario alcanzado',
          pausedUntil: '2026-12-01T08:30:00Z',
          publishedToday: 3,
          publishedWeek: 14,
          status: 'paused',
          weeklyLimit: 15,
        },
      ],
      alerts: [
        {
          account: 'General',
          code: 'PRICE_REVIEW_SKIPPED',
          createdAt: '2026-11-30T09:50:00Z',
          id: 'al-1',
          message: 'Productos omitidos',
          severity: 'warning',
        },
      ],
      leads: {
        awaitingReply: 6,
        products: [
          {
            activeListings: 4,
            clicks14d: 100,
            familyKey: 'calcetas',
            focus: false,
            label: 'Calcetas',
            leads14d: 4,
            leadsPer100Clicks: 4.0,
          },
          {
            activeListings: 6,
            clicks14d: 300,
            familyKey: 'camisas',
            focus: true,
            label: 'Camisas compresión',
            leads14d: 16,
            leadsPer100Clicks: 5.3,
          },
        ],
        total14d: 20,
        unanswered: [],
        unansweredRecent: 3,
      },
      listings: {
        actionable: 1,
        items: [
          {
            account: 'Dylan Steven',
            ageDays: 14,
            clicks14d: 94,
            executable: true,
            isExactTwin: false,
            key: 'lst-1',
            leads14d: 6,
            listedOn: '2026-11-16',
            pendingAction: null,
            pendingActionId: null,
            recommendation: 'renew',
            recommendationLabel: 'Renovar',
            recommendationReason: 'Elegible',
            status: 'in_stock',
            title: 'Camisa compresión',
          },
          {
            account: 'La Comarca Sport',
            ageDays: 16,
            clicks14d: 20,
            executable: false,
            isExactTwin: false,
            key: 'lst-2',
            leads14d: 1,
            listedOn: '2026-11-14',
            pendingAction: 'mark_available',
            pendingActionId: 4,
            recommendation: 'mark_available',
            recommendationLabel: 'Reactivar',
            recommendationReason: 'Hay stock',
            status: 'out_of_stock',
            title: 'Straps',
          },
        ],
        totalActive: 38,
      },
      queue: {
        summary: {
          approved: 2,
          blocked: 1,
          failed: 0,
          planned: 1,
          published: 14,
          queued: 1,
        },
        upcoming: [
          {
            account: 'Dylan Steven',
            approved: true,
            detail: '',
            id: 'q-1',
            name: 'Camisa',
            scheduledAt: '2026-11-30T10:45:00',
            status: 'running',
          },
          {
            account: 'Dylan Steven',
            approved: false,
            detail: '',
            id: 'q-2',
            name: 'Calcetas',
            scheduledAt: '2026-11-30T16:00:00',
            status: 'planned',
          },
          {
            account: 'Dylan Steven',
            approved: true,
            detail: '',
            id: 'q-3',
            name: 'Short',
            scheduledAt: '2026-12-01T14:00:00',
            status: 'blocked',
          },
        ],
      },
      schedule: null,
      worker: {
        currentItem: 'Camisa',
        enabled: true,
        mode: 'auto',
        processRunning: true,
        safetyLevel: 'balanced',
        status: 'running',
      },
    },
  };
}

describe('marketplace bot presentation helpers', () => {
  it('clamps account quota percentages and ignores missing limits', () => {
    expect(computeQuotaPercent(2, 3)).toBe(67);
    expect(computeQuotaPercent(5, 3)).toBe(100);
    expect(computeQuotaPercent(0, 3)).toBe(0);
    expect(computeQuotaPercent(2, null)).toBeNull();
    expect(computeQuotaPercent(2, 0)).toBeNull();
  });

  it('maps queue item statuses to semantic badge tones', () => {
    const base: MarketplaceBotQueueItem = {
      account: 'Dylan',
      approved: false,
      detail: '',
      id: 'q-1',
      name: 'Item',
      scheduledAt: '2026-11-30T10:00:00',
      status: 'planned',
    };
    expect(resolveQueueStatusTone({ ...base, status: 'running' })).toBe(
      'transit',
    );
    expect(resolveQueueStatusTone({ ...base, status: 'blocked' })).toBe(
      'cancelled',
    );
    expect(resolveQueueStatusTone({ ...base, status: 'failed' })).toBe(
      'cancelled',
    );
    expect(
      resolveQueueStatusTone({ ...base, approved: true, status: 'cancelled' }),
    ).toBe('cancelled');
    expect(
      resolveQueueStatusTone({ ...base, approved: true, status: 'retry' }),
    ).toBe('warning');
    expect(
      resolveQueueStatusTone({ ...base, approved: true, status: 'queued' }),
    ).toBe('completed');
    expect(resolveQueueStatusTone(base)).toBe('warning');
  });

  it('keeps delete destructive and only highlights executable recommendations as primary', () => {
    const base: MarketplaceBotListing = {
      account: 'Dylan Steven',
      ageDays: 14,
      clicks14d: 20,
      executable: true,
      isExactTwin: false,
      key: 'lst-1',
      leads14d: 0,
      listedOn: '2026-11-16',
      pendingAction: null,
      pendingActionId: null,
      recommendation: 'delete',
      recommendationLabel: 'Eliminar',
      recommendationReason: 'Sin rendimiento',
      status: 'in_stock',
      title: 'Producto',
    };

    expect(resolveListingActionEmphasis(base, 'delete')).toBe('danger');
    expect(resolveListingActionEmphasis(base, 'renew')).toBeUndefined();
    expect(
      resolveListingActionEmphasis(
        { ...base, executable: true, recommendation: 'renew' },
        'renew',
      ),
    ).toBe('primary');
    expect(
      resolveListingActionEmphasis(
        { ...base, executable: false, recommendation: 'none' },
        'mark_out_of_stock',
      ),
    ).toBeUndefined();
    expect(
      resolveListingActionEmphasis(
        { ...base, executable: false, recommendation: 'renew' },
        'renew',
      ),
    ).toBeUndefined();
  });

  it('derives overview metrics, funnel conversion, and daily account quotas', () => {
    const metrics = summarizeBotOverview(makeInstance());
    expect(metrics.activeAccounts).toBe(1);
    expect(metrics.totalAccounts).toBe(2);
    expect(metrics.publishedTodayTotal).toBe(5);
    expect(metrics.dailyLimitTotal).toBe(6);
    expect(metrics.plannedCount).toBe(1);
    expect(metrics.approvedCount).toBe(3);
    expect(metrics.publishedCount).toBe(14);
    expect(metrics.blockedOrFailedCount).toBe(1);
    expect(metrics.unapprovedQueueIds).toEqual(['q-2']);
    expect(metrics.actionableListingsCount).toBe(2);
    expect(metrics.listedActionableCount).toBe(2);
    expect(metrics.inStockListingsCount).toBe(1);
    expect(metrics.outOfStockListingsCount).toBe(1);
    expect(metrics.totalClicks14d).toBe(400);
    expect(metrics.conversionPer100Clicks).toBe(5.0);
    expect(metrics.focusProductsCount).toBe(1);
    expect(metrics.topProducts.map((p) => p.familyKey)).toEqual([
      'camisas',
      'calcetas',
    ]);
    expect(metrics.inFlightCommandsCount).toBe(1);

    const partialSummary = makeInstance();
    partialSummary.snapshot.queue.summary = { planned: 0 };
    expect(summarizeBotOverview(partialSummary).plannedCount).toBe(1);
  });
});
