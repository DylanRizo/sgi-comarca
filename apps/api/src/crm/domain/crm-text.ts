import type { CrmContactKind } from '@sgi/contracts';

import { CrmError } from './crm.errors.js';

/** Trim and collapse inner whitespace; blank becomes null. */
export function cleanOptionalText(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const cleaned = value.trim().replace(/\s+/gu, ' ');
  return cleaned.length === 0 ? null : cleaned;
}

/** Multi-line notes keep their line breaks; only the ends are trimmed. */
export function cleanNotes(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const cleaned = value.replace(/\r\n?/gu, '\n').trim();
  return cleaned.length === 0 ? null : cleaned;
}

/** Lowercase without diacritics, for case- and accent-insensitive search. */
export function foldForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/**
 * Canonical form used to compare contact values. Phones keep only their
 * digits; no country code is inferred or added, because that would be a
 * business rule nobody approved. Handles drop a leading `@`.
 */
export function normalizeContactValue(
  kind: CrmContactKind,
  value: string,
): string {
  const cleaned = value.trim();
  switch (kind) {
    case 'PHONE':
    case 'WHATSAPP': {
      const digits = cleaned.replace(/\D/gu, '');
      if (digits.length < 6 || digits.length > 20) {
        throw new CrmError('CRM_REQUEST_INVALID');
      }
      return digits;
    }
    case 'EMAIL': {
      const email = cleaned.toLowerCase();
      if (!emailPattern.test(email)) throw new CrmError('CRM_REQUEST_INVALID');
      return email;
    }
    case 'FACEBOOK':
    case 'INSTAGRAM':
    case 'TIKTOK': {
      const handle = cleaned.replace(/^@+/u, '').toLowerCase();
      if (handle.length === 0) throw new CrmError('CRM_REQUEST_INVALID');
      return handle;
    }
    case 'OTHER': {
      const other = foldForSearch(cleaned);
      if (other.length === 0) throw new CrmError('CRM_REQUEST_INVALID');
      return other;
    }
  }
}

/**
 * Phone and WhatsApp numbers are the same identifier for duplicate detection:
 * a WhatsApp number is a phone number.
 */
export function duplicateGroup(kind: CrmContactKind): string {
  return kind === 'PHONE' || kind === 'WHATSAPP' ? 'PHONE' : kind;
}

/** Server-computed search document: name, locality and contact values. */
export function buildSearchText(
  displayName: string,
  locality: string | null,
  contacts: readonly { value: string; normalizedValue: string }[],
): string {
  const parts = [
    displayName,
    locality ?? '',
    ...contacts.flatMap((contact) => [contact.value, contact.normalizedValue]),
  ];
  return foldForSearch(parts.join(' ')).slice(0, 2000);
}
