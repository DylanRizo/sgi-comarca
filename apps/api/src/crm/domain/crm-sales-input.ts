import {
  crmInterestKinds,
  crmInterestStatuses,
  crmLimits,
  type CreateCrmInterestRequest,
  type CrmInterestKind,
  type CrmInterestStatus,
  type LinkCrmSaleRequest,
} from '@sgi/contracts';

import {
  inventoryDecimalString,
  inventoryScaledInteger,
  maximumScaledInventoryQuantity,
} from '../../inventory/inventory-quantity.js';
import {
  boundedText,
  invalid,
  isRecord,
  optionalUuid,
  requireUuid,
} from './crm-customer-input.js';

export interface NormalizedSaleLink {
  customerId: string;
  opportunityId: string | null;
  note: string;
}

/** A link made after the sale always says why. */
export function normalizeSaleLink(
  input: LinkCrmSaleRequest,
): NormalizedSaleLink {
  if (!isRecord(input)) return invalid();
  return {
    customerId: requireUuid(input.customerId),
    note: boundedText(input.note, crmLimits.saleLinkNote, true) ?? '',
    opportunityId: optionalUuid(input.opportunityId),
  };
}

export function normalizeRevokeReason(value: unknown): string {
  return boundedText(value, crmLimits.revokeReason, true) ?? '';
}

export function interestKind(value: unknown): CrmInterestKind {
  return crmInterestKinds.includes(value as CrmInterestKind)
    ? (value as CrmInterestKind)
    : invalid();
}

export function interestStatus(value: unknown): CrmInterestStatus {
  return crmInterestStatuses.includes(value as CrmInterestStatus)
    ? (value as CrmInterestStatus)
    : invalid();
}

/** A positive `Decimal(18,4)` quantity in its canonical form, or null. */
export function optionalQuantity(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return invalid();
  const scaled = inventoryScaledInteger(value.trim());
  if (
    scaled === null ||
    scaled <= 0n ||
    scaled > maximumScaledInventoryQuantity
  ) {
    return invalid();
  }
  return inventoryDecimalString(scaled);
}

export interface NormalizedInterestCreate {
  customerId: string;
  productId: string;
  kind: CrmInterestKind;
  quantity: string | null;
  variantNote: string | null;
  opportunityId: string | null;
}

export function normalizeInterestCreate(
  input: CreateCrmInterestRequest,
): NormalizedInterestCreate {
  if (!isRecord(input)) return invalid();
  return {
    customerId: requireUuid(input.customerId),
    kind: interestKind(input.kind),
    opportunityId: optionalUuid(input.opportunityId),
    productId: requireUuid(input.productId),
    quantity: optionalQuantity(input.quantity),
    variantNote: boundedText(input.variantNote, crmLimits.variantNote, false),
  };
}
