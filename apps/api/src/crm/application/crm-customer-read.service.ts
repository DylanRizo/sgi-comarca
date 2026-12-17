import type {
  CrmActor,
  CrmChannelView,
  CrmContactKind,
  CrmCustomerDetail,
  CrmCustomerListQuery,
  CrmCustomerSummary,
  CrmPersonRef,
  CrmRelationship,
  PaginatedData,
} from '@sgi/contracts';
import { crmLimits, crmRelationships } from '@sgi/contracts';
import type { DatabaseClient, Prisma } from '@sgi/database';

import { EffectivePermissionsService } from '../../auth/application/effective-permissions.service.js';
import { pageOffset, pageResult } from '../../common/pagination.js';
import { requireUuid } from '../domain/crm-customer-input.js';
import { foldForSearch } from '../domain/crm-text.js';
import { CrmError } from '../domain/crm.errors.js';
import { assertActorPermission, normalizeActor } from './crm-command-runner.js';

const person = { select: { id: true, displayName: true } } as const;

const channel = { select: { id: true, code: true, name: true } } as const;

const activeContacts = {
  where: { removedAt: null },
  orderBy: [{ kind: 'asc' }, { isPrimary: 'desc' }, { createdAt: 'asc' }],
  select: {
    id: true,
    kind: true,
    value: true,
    label: true,
    isPrimary: true,
    createdAt: true,
  },
} as const satisfies Prisma.CrmCustomer$contactPointsArgs;

/**
 * What makes a record a customer (owner decision of 2026-12-17): an active
 * link to a sale that is not cancelled. Revoking the link or cancelling the
 * sale turns it back into a prospect; nothing is stored.
 */
const purchaseLink = {
  revokedAt: null,
  sale: { status: { not: 'CANCELLED' } },
} as const satisfies Prisma.CrmSaleLinkWhereInput;

const summarySelect = {
  id: true,
  customerNumber: true,
  kind: true,
  displayName: true,
  locality: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
  sourceChannel: channel,
  owner: person,
  contactPoints: activeContacts,
  saleLinks: { where: purchaseLink, select: { id: true }, take: 1 },
} as const satisfies Prisma.CrmCustomerSelect;

const detailSelect = {
  ...summarySelect,
  notes: true,
  archiveReason: true,
  createdBy: person,
  archivedBy: person,
} as const satisfies Prisma.CrmCustomerSelect;

type SummaryRecord = Prisma.CrmCustomerGetPayload<{
  select: typeof summarySelect;
}>;
type DetailRecord = Prisma.CrmCustomerGetPayload<{
  select: typeof detailSelect;
}>;

/** The contact a list shows first: a primary, preferring direct messaging. */
const contactPreference: readonly CrmContactKind[] = [
  'WHATSAPP',
  'PHONE',
  'EMAIL',
  'INSTAGRAM',
  'FACEBOOK',
  'TIKTOK',
  'OTHER',
];

function primaryContact(
  record: SummaryRecord,
): CrmCustomerSummary['primaryContact'] {
  for (const kind of contactPreference) {
    const point = record.contactPoints.find(
      (candidate) => candidate.kind === kind && candidate.isPrimary,
    );
    if (point) return { kind: point.kind, value: point.value };
  }
  return null;
}

function personRef(value: { id: string; displayName: string }): CrmPersonRef {
  return { id: value.id, displayName: value.displayName };
}

function mapSummary(record: SummaryRecord): CrmCustomerSummary {
  return {
    id: record.id,
    customerNumber: record.customerNumber,
    kind: record.kind,
    displayName: record.displayName,
    relationship: record.saleLinks.length > 0 ? 'CUSTOMER' : 'PROSPECT',
    sourceChannel: record.sourceChannel,
    owner: record.owner ? personRef(record.owner) : null,
    locality: record.locality,
    primaryContact: primaryContact(record),
    archived: record.archivedAt !== null,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function mapDetail(record: DetailRecord): CrmCustomerDetail {
  return {
    ...mapSummary(record),
    notes: record.notes,
    contactPoints: record.contactPoints.map((point) => ({
      id: point.id,
      kind: point.kind,
      value: point.value,
      label: point.label,
      isPrimary: point.isPrimary,
      createdAt: point.createdAt.toISOString(),
    })),
    createdBy: personRef(record.createdBy),
    archivedAt: record.archivedAt?.toISOString() ?? null,
    archivedBy: record.archivedBy ? personRef(record.archivedBy) : null,
    archiveReason: record.archiveReason,
  };
}

/** `LIKE` wildcards in user input are literal text, not patterns. */
function literalSearch(value: string): string {
  return value.replace(/[\\%_]/gu, '');
}

function relationshipFilter(
  relationship: CrmRelationship | undefined,
): Prisma.CrmCustomerWhereInput {
  if (relationship === 'CUSTOMER') return { saleLinks: { some: purchaseLink } };
  if (relationship === 'PROSPECT') return { saleLinks: { none: purchaseLink } };
  return {};
}

export class CrmCustomerReadService {
  private readonly permissions: EffectivePermissionsService;

  constructor(private readonly client: DatabaseClient) {
    this.permissions = new EffectivePermissionsService(client);
  }

  /** Reads revalidate access too, so a non-HTTP caller cannot skip the guard. */
  private async authorize(actor: CrmActor, permission: string): Promise<void> {
    const normalized = normalizeActor(actor);
    await assertActorPermission(
      this.permissions,
      this.client,
      normalized.userId,
      permission,
    );
  }

  async list(
    actor: CrmActor,
    query: CrmCustomerListQuery,
  ): Promise<PaginatedData<CrmCustomerSummary>> {
    await this.authorize(actor, 'crm.read');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      (query.relationship !== undefined &&
        !crmRelationships.includes(query.relationship))
    ) {
      throw new CrmError('CRM_REQUEST_INVALID');
    }
    const and: Prisma.CrmCustomerWhereInput[] = [
      relationshipFilter(query.relationship),
    ];
    if (!query.includeArchived) and.push({ archivedAt: null });
    if (query.channelId) {
      and.push({ sourceChannelId: requireUuid(query.channelId) });
    }
    if (query.ownerUserId) {
      and.push({ ownerUserId: requireUuid(query.ownerUserId) });
    }
    const locality = literalSearch(query.locality?.trim() ?? '');
    if (locality) {
      and.push({ locality: { contains: locality, mode: 'insensitive' } });
    }
    const search = literalSearch(
      foldForSearch(query.q ?? '').slice(0, crmLimits.search),
    );
    if (search) {
      and.push({
        OR: [
          { searchText: { contains: search } },
          { customerNumber: { contains: search.toUpperCase() } },
        ],
      });
    }
    const where: Prisma.CrmCustomerWhereInput = { AND: and };
    const [totalItems, records] = await this.client.$transaction([
      this.client.crmCustomer.count({ where }),
      this.client.crmCustomer.findMany({
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        select: summarySelect,
        skip: pageOffset({ page, pageSize }),
        take: pageSize,
        where,
      }),
    ]);
    return pageResult(records.map(mapSummary), totalItems, {
      page,
      pageSize,
    });
  }

  async get(actor: CrmActor, id: string): Promise<CrmCustomerDetail> {
    await this.authorize(actor, 'crm.read');
    return this.detail(requireUuid(id));
  }

  /** Internal projection after a command; the command already authorized. */
  async detail(id: string): Promise<CrmCustomerDetail> {
    const record = await this.client.crmCustomer.findUnique({
      select: detailSelect,
      where: { id },
    });
    if (!record) throw new CrmError('CRM_CUSTOMER_NOT_FOUND');
    return mapDetail(record);
  }

  async channels(actor: CrmActor): Promise<readonly CrmChannelView[]> {
    await this.authorize(actor, 'crm.read');
    return this.client.crmChannel.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: { id: true, code: true, name: true },
      where: { active: true },
    });
  }

  /** Only what a selector needs: identifier and display name. */
  async assignableUsers(actor: CrmActor): Promise<readonly CrmPersonRef[]> {
    await this.authorize(actor, 'crm.manage');
    return this.client.user.findMany({
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      select: { id: true, displayName: true },
      where: { activatedAt: { not: null }, status: 'ACTIVE' },
    });
  }
}
