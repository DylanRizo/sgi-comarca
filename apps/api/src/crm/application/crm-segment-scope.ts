import type { CrmRelationship } from '@sgi/contracts';
import { crmUnassignedOwner } from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import type { NormalizedSegmentFilters } from '../domain/crm-segment-input.js';

/**
 * What makes a record a customer (owner decision of 2026-12-17): an active
 * link to a sale that is not cancelled. Revoking the link or cancelling the
 * sale turns it back into a prospect; nothing is stored.
 */
export const purchaseLink = {
  revokedAt: null,
  sale: { status: { not: 'CANCELLED' } },
} as const satisfies Prisma.CrmSaleLinkWhereInput;

export function relationshipFilter(
  relationship: CrmRelationship | undefined,
): Prisma.CrmCustomerWhereInput {
  if (relationship === 'CUSTOMER') return { saleLinks: { some: purchaseLink } };
  if (relationship === 'PROSPECT') return { saleLinks: { none: purchaseLink } };
  return {};
}

/** `LIKE` wildcards in user input are literal text, not patterns. */
export function literalSearch(value: string): string {
  return value.replace(/[\\%_]/gu, '');
}

const dayMs = 86_400_000;

/**
 * Turn a validated segment definition into a customer filter. Every clause is
 * built from the closed list, never from the stored JSON directly. Purchase
 * filters resolve their customers first with one aggregated, parameterized
 * query, because a count over related rows is not a Prisma relation filter.
 */
export async function segmentWhere(
  client: Pick<DatabaseClient, '$queryRaw'>,
  filters: NormalizedSegmentFilters,
  now: Date,
): Promise<Prisma.CrmCustomerWhereInput> {
  const and: Prisma.CrmCustomerWhereInput[] = [
    { archivedAt: null },
    relationshipFilter(filters.relationship),
  ];
  if (filters.channelIds) {
    and.push({ sourceChannelId: { in: filters.channelIds } });
  }
  if (filters.ownerUserId) {
    and.push({
      ownerUserId:
        filters.ownerUserId === crmUnassignedOwner ? null : filters.ownerUserId,
    });
  }
  if (filters.locality) {
    const locality = literalSearch(filters.locality);
    if (locality) {
      and.push({ locality: { contains: locality, mode: 'insensitive' } });
    }
  }
  if (filters.hasOpenOpportunity === true) {
    and.push({
      opportunities: {
        some: {
          status: 'OPEN',
          ...(filters.stageId ? { stageId: filters.stageId } : {}),
        },
      },
    });
  } else if (filters.hasOpenOpportunity === false) {
    and.push({ opportunities: { none: { status: 'OPEN' } } });
  }
  if (filters.interestProductId) {
    and.push({
      interests: {
        some: {
          productId: filters.interestProductId,
          status: { in: ['ACTIVE', 'NOTIFIED'] },
          ...(filters.waitlistOnly ? { kind: 'WAITLIST' } : {}),
        },
      },
    });
  }
  if (filters.noInteractionForDays) {
    const since = new Date(
      now.getTime() - filters.noInteractionForDays * dayMs,
    );
    and.push({ interactions: { none: { occurredAt: { gte: since } } } });
  }
  if (filters.createdWithinDays) {
    const since = new Date(now.getTime() - filters.createdWithinDays * dayMs);
    and.push({ createdAt: { gte: since } });
  }
  if (
    filters.minPurchases !== undefined ||
    filters.purchasedWithinDays !== undefined ||
    filters.noPurchaseForDays !== undefined
  ) {
    const minimum = filters.minPurchases ?? 1;
    const within = filters.purchasedWithinDays ?? null;
    const lapsed = filters.noPurchaseForDays ?? null;
    // Days are Managua calendar days, like the sale's own business date.
    const rows = await client.$queryRaw<{ id: string }[]>`
      SELECT l.customer_id AS id
      FROM crm_sale_links l
      JOIN sales s ON s.id = l.sale_id
      WHERE l.revoked_at IS NULL AND s.status <> 'CANCELLED'
      GROUP BY l.customer_id
      HAVING COUNT(*) >= ${minimum}::int
        AND (${within}::int IS NULL OR MAX(s.business_date)
          >= (${now}::timestamptz AT TIME ZONE 'America/Managua')::date - ${within}::int)
        AND (${lapsed}::int IS NULL OR MAX(s.business_date)
          < (${now}::timestamptz AT TIME ZONE 'America/Managua')::date - ${lapsed}::int)
    `;
    and.push({ id: { in: rows.map((row) => row.id) } });
  }
  return { AND: and };
}
