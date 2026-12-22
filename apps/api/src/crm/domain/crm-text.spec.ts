import { describe, expect, it } from 'vitest';

import {
  buildSearchText,
  cleanNotes,
  cleanOptionalText,
  duplicateGroup,
  foldForSearch,
  normalizeContactValue,
} from './crm-text.js';
import { CrmError } from './crm.errors.js';

describe('CRM text normalization', () => {
  it('collapses whitespace and turns blank into null', () => {
    expect(cleanOptionalText('  Ana   María  ')).toBe('Ana María');
    expect(cleanOptionalText('   ')).toBeNull();
    expect(cleanOptionalText(undefined)).toBeNull();
    expect(cleanNotes('  primera\r\nsegunda  ')).toBe('primera\nsegunda');
  });

  it('folds case and diacritics for search', () => {
    expect(foldForSearch('  JOSÉ   Peña ')).toBe('jose pena');
  });

  it('keeps phone digits without inferring a country code', () => {
    expect(normalizeContactValue('PHONE', '+505 8888-0000')).toBe(
      '50588880000',
    );
    expect(normalizeContactValue('WHATSAPP', '8888 0000')).toBe('88880000');
    expect(() => normalizeContactValue('PHONE', '12-34')).toThrow(CrmError);
  });

  it('normalizes emails and social handles', () => {
    expect(normalizeContactValue('EMAIL', ' Ana@Example.COM ')).toBe(
      'ana@example.com',
    );
    expect(() => normalizeContactValue('EMAIL', 'not-an-email')).toThrow(
      CrmError,
    );
    expect(normalizeContactValue('INSTAGRAM', '@@Tienda.Demo')).toBe(
      'tienda.demo',
    );
    expect(() => normalizeContactValue('TIKTOK', '@')).toThrow(CrmError);
  });

  it('treats phone and WhatsApp as one identifier for duplicates', () => {
    expect(duplicateGroup('WHATSAPP')).toBe(duplicateGroup('PHONE'));
    expect(duplicateGroup('EMAIL')).toBe('EMAIL');
  });

  it('builds a bounded folded search document', () => {
    expect(
      buildSearchText('Ángel Ruiz', 'León', [
        { normalizedValue: '88880000', value: '8888-0000' },
      ]),
    ).toBe('angel ruiz leon 8888-0000 88880000');
    expect(buildSearchText('x'.repeat(3000), null, [])).toHaveLength(2000);
  });
});
