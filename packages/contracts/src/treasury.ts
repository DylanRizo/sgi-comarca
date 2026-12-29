export const treasuryCurrencies = ['NIO', 'USD'] as const;
export type TreasuryCurrency = (typeof treasuryCurrencies)[number];

export const treasuryAccountKinds = ['CASH', 'BANK', 'CARD', 'PARTNER_RECEIVABLE'] as const;
export type TreasuryAccountKind = (typeof treasuryAccountKinds)[number];

export const treasuryMovementKinds = [
  'TRANSFER',
  'CARD_PAYMENT',
  'CARD_EXPENSE',
  'CARD_PURCHASE',
  'CARD_FEE',
  'CARD_CREDIT',
  'PERSONAL_CHARGE',
  'PARTNER_REIMBURSEMENT',
  'FINANCE_ENTRY',
  'SALE_RECEIPT',
  'ADJUSTMENT',
  'REFERENCE_RATE',
] as const;
export type TreasuryMovementKind = (typeof treasuryMovementKinds)[number];
export type TreasuryEventKind = TreasuryMovementKind | 'OPENING' | 'ACCOUNT_CREATED' | 'ADJUSTMENT_REQUEST' | 'ADJUSTMENT_REJECTION';

export interface TreasuryAccountInput {
  name: string;
  kind: TreasuryAccountKind;
  currencies: TreasuryCurrency[];
  holderUserId?: string;
}

export interface TreasuryOpeningInput {
  closingId: string;
  balances: { pocketId: string; amount: string; bookNio?: string }[];
}

export interface TreasuryMovementInput {
  kind: TreasuryMovementKind;
  occurredAt: string;
  note: string;
  pocketId?: string;
  targetPocketId?: string;
  amount?: string;
  targetAmount?: string;
  rate?: string;
  fee?: string;
  sourceId?: string;
  categoryId?: string;
  allocations?: { pocketId: string; position: number }[];
}

export interface TreasuryAccountView {
  id: string;
  name: string;
  kind: TreasuryAccountKind;
  holderName: string | null;
  pockets: { id: string; currency: TreasuryCurrency; balance: string | null }[];
}

export interface TreasuryEventView {
  id: string;
  kind: TreasuryEventKind;
  occurredAt: string;
  actorName: string;
  note: string;
  resultNio: string | null;
  exchangeDifferenceNio: string | null;
  adjustment: { accountName: string; currency: TreasuryCurrency; amount: string } | null;
  /** For a rejection: true when whoever asked for the adjustment took it back. */
  withdrawn: boolean | null;
  postings: { accountName: string; currency: TreasuryCurrency; amount: string }[];
}

/** ADR-033. What the web needs to offer only the actions this person has. */
export interface TreasuryPendingAdjustmentView extends TreasuryEventView {
  requestedByViewer: boolean;
  heldByViewer: boolean;
  /** Another request for the same account and amount is pending, or was approved lately. */
  repeated: 'APPROVED' | 'PENDING' | null;
}

export interface TreasuryOverview {
  openedAt: string | null;
  accounts: TreasuryAccountView[];
  unallocated: { financeEntries: number; saleReceipts: number };
  byCurrency: { currency: TreasuryCurrency; available: string; debt: string }[];
  availableNio: string | null;
  freeNio: string | null;
  rate: { value: string; occurredAt: string; source: 'MANUAL' | 'PAYMENT' } | null;
  recent: TreasuryEventView[];
  pendingAdjustments: TreasuryPendingAdjustmentView[];
}

export interface TreasurySourceChoice {
  id: string;
  label: string;
  occurredAt: string;
  currency: TreasuryCurrency;
  parts: { position: number; amount: string; method: string }[];
}

export interface TreasuryChoices {
  financeEntries: TreasurySourceChoice[];
  saleReceipts: TreasurySourceChoice[];
  cardCharges: { id: string; note: string; occurredAt: string; amount: string; currency: TreasuryCurrency }[];
  closings: { id: string; businessDate: string; closedAt: string }[];
}
