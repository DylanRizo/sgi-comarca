import type {
  CreateCrmCustomerRequest,
  CrmContactKind,
  CrmContactPointInput,
  CrmCustomerDetail,
  CrmCustomerKind,
  UpdateCrmCustomerRequest,
} from '@sgi/contracts';
import { crmLimits } from '@sgi/contracts';

export interface ContactDraft {
  /** Present while the row still shows its saved value. */
  id: string | null;
  savedValue: string | null;
  kind: CrmContactKind;
  value: string;
  label: string;
  isPrimary: boolean;
  /** Stable React key; never sent to the server. */
  rowKey: string;
}

export interface CustomerDraft {
  kind: CrmCustomerKind;
  displayName: string;
  sourceChannelId: string;
  ownerUserId: string;
  locality: string;
  notes: string;
  contacts: ContactDraft[];
}

export function emptyCustomerDraft(): CustomerDraft {
  return {
    contacts: [],
    displayName: '',
    kind: 'PERSON',
    locality: '',
    notes: '',
    ownerUserId: '',
    sourceChannelId: '',
  };
}

export function draftFromCustomer(customer: CrmCustomerDetail): CustomerDraft {
  return {
    contacts: customer.contactPoints.map((point) => ({
      id: point.id,
      isPrimary: point.isPrimary,
      kind: point.kind,
      label: point.label ?? '',
      rowKey: point.id,
      savedValue: point.value,
      value: point.value,
    })),
    displayName: customer.displayName,
    kind: customer.kind,
    locality: customer.locality ?? '',
    notes: customer.notes ?? '',
    ownerUserId: customer.owner?.id ?? '',
    sourceChannelId: customer.sourceChannel?.id ?? '',
  };
}

export function newContactDraft(
  kind: CrmContactKind = 'WHATSAPP',
): ContactDraft {
  return {
    id: null,
    isPrimary: false,
    kind,
    label: '',
    rowKey: crypto.randomUUID(),
    savedValue: null,
    value: '',
  };
}

/**
 * A saved contact keeps its identity only while its kind and text are
 * unchanged; editing the text turns it into a new contact (the server never
 * rewrites a saved value).
 */
function contactInput(contact: ContactDraft): CrmContactPointInput {
  const value = contact.value.trim();
  const label = contact.label.trim();
  const keepsIdentity =
    contact.id !== null &&
    contact.savedValue !== null &&
    value === contact.savedValue.trim();
  return {
    ...(keepsIdentity && contact.id ? { id: contact.id } : {}),
    isPrimary: contact.isPrimary,
    kind: contact.kind,
    label: label || null,
    value,
  };
}

export function draftProblems(draft: CustomerDraft): string[] {
  const problems: string[] = [];
  const name = draft.displayName.trim();
  if (!name) problems.push('Escribe el nombre de la persona o negocio.');
  if (name.length > crmLimits.displayName)
    problems.push('El nombre es demasiado largo.');
  if (draft.contacts.some((contact) => !contact.value.trim()))
    problems.push('Completa o elimina los contactos vacíos.');
  if (draft.contacts.length > crmLimits.contactPoints)
    problems.push(`Registra como máximo ${crmLimits.contactPoints} contactos.`);
  if (draft.notes.length > crmLimits.notes)
    problems.push('Las notas son demasiado largas.');
  return problems;
}

export function createRequest(
  draft: CustomerDraft,
  acknowledgeDuplicates: boolean,
): CreateCrmCustomerRequest {
  return {
    contactPoints: draft.contacts.map(contactInput),
    displayName: draft.displayName.trim(),
    kind: draft.kind,
    locality: draft.locality.trim() || null,
    notes: draft.notes.trim() || null,
    ownerUserId: draft.ownerUserId || null,
    sourceChannelId: draft.sourceChannelId || null,
    ...(acknowledgeDuplicates ? { acknowledgeDuplicates: true } : {}),
  };
}

export function updateRequest(
  draft: CustomerDraft,
  expectedVersion: number,
  acknowledgeDuplicates: boolean,
): UpdateCrmCustomerRequest {
  const { kind, ...rest } = createRequest(draft, acknowledgeDuplicates);
  return { ...rest, expectedVersion, kind };
}

/**
 * Mirror the server rule so the form shows what will be saved: every kind with
 * contacts has exactly one primary, the first of that kind unless another was
 * chosen.
 */
export function settlePrimaries(
  contacts: readonly ContactDraft[],
): ContactDraft[] {
  const chosen = new Map<CrmContactKind, string>();
  for (const contact of contacts) {
    if (contact.isPrimary && !chosen.has(contact.kind)) {
      chosen.set(contact.kind, contact.rowKey);
    }
  }
  for (const contact of contacts) {
    if (!chosen.has(contact.kind)) chosen.set(contact.kind, contact.rowKey);
  }
  return contacts.map((contact) => ({
    ...contact,
    isPrimary: chosen.get(contact.kind) === contact.rowKey,
  }));
}

/** Marking one contact primary clears the flag on the others of its kind. */
export function markPrimary(
  contacts: readonly ContactDraft[],
  rowKey: string,
): ContactDraft[] {
  const target = contacts.find((contact) => contact.rowKey === rowKey);
  if (!target) return [...contacts];
  return contacts.map((contact) =>
    contact.kind === target.kind
      ? { ...contact, isPrimary: contact.rowKey === rowKey }
      : contact,
  );
}
