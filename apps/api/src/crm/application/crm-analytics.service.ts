import type {
  CrmActor,
  CrmAnalytics,
  CrmAnalyticsQuery,
  CrmChannelView,
  CrmInteractionKind,
  CrmSalesAnalytics,
} from '@sgi/contracts';
import { crmLimits } from '@sgi/contracts';
import type { DatabaseClient } from '@sgi/database';

import { ratioString } from '../../analytics/analytics-margin.js';
import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { centsToMoney, moneyToCents } from '../../common/money.js';
import { normalizeAnalyticsRange } from '../domain/crm-segment-input.js';
import { CrmAccess } from './crm-access.js';
import { CrmSegmentService } from './crm-segment.service.js';

interface ChannelRow {
  channel_id: string | null;
  channel_code: string | null;
  channel_name: string | null;
}

function channelOf(row: ChannelRow): CrmChannelView | null {
  return row.channel_id && row.channel_code && row.channel_name
    ? { code: row.channel_code, id: row.channel_id, name: row.channel_name }
    : null;
}

function count(value: bigint | number | null | undefined): number {
  return Number(value ?? 0);
}

/** Integer cents divided by a count, rounded half-up; null for none. */
function averageMoney(total: string, divisor: number): string | null {
  if (divisor === 0) return null;
  const cents = moneyToCents(total) ?? 0n;
  const n = BigInt(divisor);
  return centsToMoney((cents * 2n + n) / (2n * n));
}

/**
 * ADR-027 CRM-4: commercial analytics. Pure reads with aggregated,
 * parameterized SQL over Managua business days. `crm.read` opens it; figures
 * from linked sales also need `sales.read` and amounts `finances.read`. A
 * hidden figure is null, never zero. With a segment, every figure but the
 * link coverage is limited to its members.
 */
export class CrmAnalyticsService {
  private readonly access: CrmAccess;
  private readonly permissions: EffectivePermissionsService;
  private readonly segments: CrmSegmentService;

  constructor(private readonly client: DatabaseClient) {
    this.access = new CrmAccess(client);
    this.permissions = new EffectivePermissionsService(client);
    this.segments = new CrmSegmentService(client);
  }

  async summary(
    actor: CrmActor,
    query: CrmAnalyticsQuery,
    now = new Date(),
  ): Promise<CrmAnalytics> {
    const reader = await this.access.authorize(actor, 'crm.read');
    const { from, to } = normalizeAnalyticsRange(query?.from, query?.to);
    const [canSeeSales, canSeeMoney] = await Promise.all([
      this.permissions.hasPermissionUsing(
        this.client,
        reader.userId,
        'sales.read',
      ),
      this.access.canSeeMoney(reader.userId),
    ]);
    let segment: CrmAnalytics['segment'] = null;
    let ids: string[] = [];
    if (query.segmentId) {
      const members = await this.segments.membersWhere(query.segmentId, now);
      const rows = await this.client.crmCustomer.findMany({
        select: { id: true },
        where: members.where,
      });
      ids = rows.map((row) => row.id);
      segment = { id: query.segmentId.toLowerCase(), name: members.name };
    }
    const scoped = segment !== null;

    const [
      portfolio,
      byChannel,
      pipeline,
      stages,
      kinds,
      followUps,
      demand,
      top,
    ] = await Promise.all([
      this.client.$queryRaw<
        { active: bigint; customers: bigint; new_records: bigint }[]
      >`
          SELECT
            COUNT(*) AS active,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM crm_sale_links l JOIN sales s ON s.id = l.sale_id
              WHERE l.customer_id = c.id AND l.revoked_at IS NULL AND s.status <> 'CANCELLED'
            )) AS customers,
            COUNT(*) FILTER (WHERE (c.created_at AT TIME ZONE 'America/Managua')::date
              BETWEEN ${from}::date AND ${to}::date) AS new_records
          FROM crm_customers c
          WHERE c.archived_at IS NULL
            AND (NOT ${scoped}::boolean OR c.id = ANY(${ids}::uuid[]))
        `,
      this.client.$queryRaw<
        (ChannelRow & { records: bigint; customers: bigint })[]
      >`
          SELECT
            ch.id AS channel_id, ch.code AS channel_code, ch.name AS channel_name,
            COUNT(*) AS records,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM crm_sale_links l JOIN sales s ON s.id = l.sale_id
              WHERE l.customer_id = c.id AND l.revoked_at IS NULL AND s.status <> 'CANCELLED'
            )) AS customers
          FROM crm_customers c
          LEFT JOIN crm_channels ch ON ch.id = c.source_channel_id
          WHERE c.archived_at IS NULL
            AND (NOT ${scoped}::boolean OR c.id = ANY(${ids}::uuid[]))
          GROUP BY ch.id, ch.code, ch.name
          ORDER BY records DESC, ch.name NULLS LAST
        `,
      this.client.$queryRaw<
        {
          created: bigint;
          won: bigint;
          lost: bigint;
          average_days_to_win: string | null;
        }[]
      >`
          SELECT
            COUNT(*) FILTER (WHERE (o.created_at AT TIME ZONE 'America/Managua')::date
              BETWEEN ${from}::date AND ${to}::date) AS created,
            COUNT(*) FILTER (WHERE o.status = 'WON'
              AND (o.closed_at AT TIME ZONE 'America/Managua')::date BETWEEN ${from}::date AND ${to}::date) AS won,
            COUNT(*) FILTER (WHERE o.status = 'LOST'
              AND (o.closed_at AT TIME ZONE 'America/Managua')::date BETWEEN ${from}::date AND ${to}::date) AS lost,
            (AVG(EXTRACT(EPOCH FROM (o.closed_at - o.created_at)) / 86400) FILTER (
              WHERE o.status = 'WON'
                AND (o.closed_at AT TIME ZONE 'America/Managua')::date BETWEEN ${from}::date AND ${to}::date
            ))::numeric(10, 1)::text AS average_days_to_win
          FROM crm_opportunities o
          WHERE (NOT ${scoped}::boolean OR o.customer_id = ANY(${ids}::uuid[]))
        `,
      this.client.$queryRaw<
        {
          id: string;
          code: string;
          name: string;
          position: number;
          open: bigint;
          estimated_total: string;
        }[]
      >`
          SELECT st.id, st.code, st.name, st.position,
            COUNT(o.id) AS open,
            COALESCE(SUM(o.estimated_amount), 0)::numeric(20, 2)::text AS estimated_total
          FROM crm_pipeline_stages st
          LEFT JOIN crm_opportunities o
            ON o.stage_id = st.id AND o.status = 'OPEN'
            AND (NOT ${scoped}::boolean OR o.customer_id = ANY(${ids}::uuid[]))
          WHERE st.active AND st.outcome = 'OPEN'
          GROUP BY st.id, st.code, st.name, st.position
          ORDER BY st.position, st.name
        `,
      this.client.$queryRaw<{ kind: CrmInteractionKind; count: bigint }[]>`
          SELECT i.kind::text AS kind, COUNT(*) AS count
          FROM crm_interactions i
          WHERE (i.occurred_at AT TIME ZONE 'America/Managua')::date BETWEEN ${from}::date AND ${to}::date
            AND (NOT ${scoped}::boolean OR i.customer_id = ANY(${ids}::uuid[]))
          GROUP BY i.kind
          ORDER BY count DESC, kind
        `,
      this.client.$queryRaw<
        { completed: bigint; on_time: bigint; overdue: bigint }[]
      >`
          SELECT
            COUNT(*) FILTER (WHERE f.status = 'DONE'
              AND (f.completed_at AT TIME ZONE 'America/Managua')::date BETWEEN ${from}::date AND ${to}::date) AS completed,
            COUNT(*) FILTER (WHERE f.status = 'DONE' AND f.completed_at <= f.due_at
              AND (f.completed_at AT TIME ZONE 'America/Managua')::date BETWEEN ${from}::date AND ${to}::date) AS on_time,
            COUNT(*) FILTER (WHERE f.status = 'PENDING' AND f.due_at < ${now}::timestamptz) AS overdue
          FROM crm_follow_ups f
          WHERE (NOT ${scoped}::boolean OR f.customer_id = ANY(${ids}::uuid[]))
        `,
      this.client.$queryRaw<{ interests: bigint; waitlist: bigint }[]>`
          SELECT
            COUNT(*) FILTER (WHERE i.kind = 'INTEREST') AS interests,
            COUNT(*) FILTER (WHERE i.kind = 'WAITLIST') AS waitlist
          FROM crm_product_interests i
          WHERE i.status IN ('ACTIVE', 'NOTIFIED')
            AND (NOT ${scoped}::boolean OR i.customer_id = ANY(${ids}::uuid[]))
        `,
      this.client.$queryRaw<
        {
          id: string;
          code: string;
          name: string;
          interests: bigint;
          waitlist: bigint;
        }[]
      >`
          SELECT p.id, p.code, p.name,
            COUNT(*) FILTER (WHERE i.kind = 'INTEREST') AS interests,
            COUNT(*) FILTER (WHERE i.kind = 'WAITLIST') AS waitlist
          FROM crm_product_interests i
          JOIN products p ON p.id = i.product_id
          WHERE i.status IN ('ACTIVE', 'NOTIFIED')
            AND (NOT ${scoped}::boolean OR i.customer_id = ANY(${ids}::uuid[]))
          GROUP BY p.id, p.code, p.name
          ORDER BY COUNT(*) DESC, p.name, p.id
          LIMIT ${crmLimits.analyticsTopProducts}
        `,
    ]);

    const totals = portfolio[0];
    const funnel = pipeline[0];
    const follow = followUps[0];
    const open = demand[0];
    const won = count(funnel?.won);
    const lost = count(funnel?.lost);
    const completed = count(follow?.completed);
    const onTime = count(follow?.on_time);

    let salesState: CrmAnalytics['salesState'] = 'HIDDEN';
    let sales: CrmSalesAnalytics | null = null;
    if (canSeeSales) {
      const settings = await this.client.crmSettings.findUnique({
        select: { saleLinkFrom: true },
        where: { id: 1 },
      });
      if (settings) {
        salesState = 'VISIBLE';
        sales = await this.sales(from, to, scoped, ids, canSeeMoney);
      } else {
        salesState = 'NOT_ACTIVE';
      }
    }

    return {
      activity: {
        byKind: kinds.map((row) => ({
          count: count(row.count),
          kind: row.kind,
        })),
        followUpsCompleted: completed,
        followUpsOnTime: onTime,
        followUpsOverdueNow: count(follow?.overdue),
        interactions: kinds.reduce((sum, row) => sum + count(row.count), 0),
        onTimeRatio: ratioString(BigInt(onTime), BigInt(completed)),
      },
      demand: {
        openInterests: count(open?.interests),
        openWaitlist: count(open?.waitlist),
        topProducts: top.map((row) => ({
          interests: count(row.interests),
          product: { code: row.code, id: row.id, name: row.name },
          waitlist: count(row.waitlist),
        })),
      },
      from,
      pipeline: {
        amountsVisible: canSeeMoney,
        averageDaysToWin: funnel?.average_days_to_win ?? null,
        created: count(funnel?.created),
        lost,
        openByStage: stages.map((row) => ({
          estimatedTotal: canSeeMoney ? row.estimated_total : null,
          open: count(row.open),
          stage: {
            code: row.code,
            id: row.id,
            name: row.name,
            outcome: 'OPEN',
            position: row.position,
          },
        })),
        winRate: ratioString(BigInt(won), BigInt(won + lost)),
        won,
      },
      portfolio: {
        activeRecords: count(totals?.active),
        byChannel: byChannel.map((row) => ({
          channel: channelOf(row),
          conversion: ratioString(
            BigInt(count(row.customers)),
            BigInt(count(row.records)),
          ),
          customers: count(row.customers),
          records: count(row.records),
        })),
        customers: count(totals?.customers),
        newRecords: count(totals?.new_records),
        prospects: count(totals?.active) - count(totals?.customers),
      },
      sales,
      salesState,
      segment,
      to,
    };
  }

  /**
   * Completed, linked sales in the period. Coverage is always over every
   * completed operational sale created since activation, so it says how much
   * of the business the rest of the figures can see.
   */
  private async sales(
    from: string,
    to: string,
    scoped: boolean,
    ids: string[],
    canSeeMoney: boolean,
  ): Promise<CrmSalesAnalytics> {
    const [coverageRows, figureRows, channelRows] = await Promise.all([
      this.client.$queryRaw<{ total: bigint; linked: bigint }[]>`
        SELECT
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM crm_sale_links l WHERE l.sale_id = s.id AND l.revoked_at IS NULL
          )) AS linked
        FROM sales s
        CROSS JOIN crm_settings st
        WHERE st.id = 1 AND s.origin = 'OPERATIONAL' AND s.status = 'COMPLETED'
          AND s.business_date BETWEEN ${from}::date AND ${to}::date
          AND s.created_at >= st.sale_link_from
      `,
      this.client.$queryRaw<
        {
          linked_sales: bigint;
          purchasing: bigint;
          repeat: bigint;
          new_customers: bigint;
          revenue: string;
        }[]
      >`
        WITH linked AS (
          SELECT l.customer_id, s.total
          FROM crm_sale_links l
          JOIN sales s ON s.id = l.sale_id
          WHERE l.revoked_at IS NULL AND s.status = 'COMPLETED'
            AND s.business_date BETWEEN ${from}::date AND ${to}::date
            AND (NOT ${scoped}::boolean OR l.customer_id = ANY(${ids}::uuid[]))
        ),
        per_customer AS (
          SELECT customer_id, COUNT(*) AS purchases FROM linked GROUP BY customer_id
        ),
        first_purchase AS (
          SELECT l.customer_id, MIN(s.business_date) AS first_day
          FROM crm_sale_links l
          JOIN sales s ON s.id = l.sale_id
          WHERE l.revoked_at IS NULL AND s.status <> 'CANCELLED'
            AND l.customer_id IN (SELECT customer_id FROM per_customer)
          GROUP BY l.customer_id
        )
        SELECT
          (SELECT COUNT(*) FROM linked) AS linked_sales,
          (SELECT COUNT(*) FROM per_customer) AS purchasing,
          (SELECT COUNT(*) FROM per_customer WHERE purchases >= 2) AS repeat,
          (SELECT COUNT(*) FROM first_purchase
            WHERE first_day BETWEEN ${from}::date AND ${to}::date) AS new_customers,
          (SELECT COALESCE(SUM(total), 0)::numeric(20, 2)::text FROM linked) AS revenue
      `,
      this.client.$queryRaw<
        (ChannelRow & { customers: bigint; revenue: string })[]
      >`
        SELECT
          ch.id AS channel_id, ch.code AS channel_code, ch.name AS channel_name,
          COUNT(DISTINCT l.customer_id) AS customers,
          COALESCE(SUM(s.total), 0)::numeric(20, 2)::text AS revenue
        FROM crm_sale_links l
        JOIN sales s ON s.id = l.sale_id
        JOIN crm_customers c ON c.id = l.customer_id
        LEFT JOIN crm_channels ch ON ch.id = c.source_channel_id
        WHERE l.revoked_at IS NULL AND s.status = 'COMPLETED'
          AND s.business_date BETWEEN ${from}::date AND ${to}::date
          AND (NOT ${scoped}::boolean OR l.customer_id = ANY(${ids}::uuid[]))
        GROUP BY ch.id, ch.code, ch.name
        ORDER BY customers DESC, ch.name NULLS LAST
      `,
    ]);
    const coverage = coverageRows[0];
    const figures = figureRows[0];
    const linked = count(coverage?.linked);
    const total = count(coverage?.total);
    const purchasing = count(figures?.purchasing);
    const revenue = figures?.revenue ?? '0.00';
    return {
      amountsVisible: canSeeMoney,
      averageRevenuePerCustomer: canSeeMoney
        ? averageMoney(revenue, purchasing)
        : null,
      byChannel: channelRows.map((row) => ({
        channel: channelOf(row),
        customers: count(row.customers),
        revenue: canSeeMoney ? row.revenue : null,
      })),
      coverage: {
        linkedSales: linked,
        ratio: ratioString(BigInt(linked), BigInt(total)),
        totalSales: total,
        unlinkedSales: total - linked,
      },
      linkedRevenue: canSeeMoney ? revenue : null,
      linkedSales: count(figures?.linked_sales),
      newCustomers: count(figures?.new_customers),
      purchasingCustomers: purchasing,
      repeatCustomers: count(figures?.repeat),
    };
  }
}
