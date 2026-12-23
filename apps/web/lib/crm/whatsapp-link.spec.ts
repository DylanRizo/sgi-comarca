import { describe, expect, it } from 'vitest';

import { whatsAppLink } from './whatsapp-link';

describe('whatsAppLink', () => {
  it.each(['8100 0001', '8100-0001', ' 81000001 '])(
    'treats eight digits as a Nicaraguan number: %s',
    (value) => {
      expect(whatsAppLink(value)).toBe('https://wa.me/50581000001');
    },
  );

  it.each(['+505 8100 0001', '(505) 8100-0001', '(+505) 8100 0001'])(
    'does not repeat a country code already written: %s',
    (value) => {
      expect(whatsAppLink(value)).toBe('https://wa.me/50581000001');
    },
  );

  it('keeps another country only when it is written with +', () => {
    expect(whatsAppLink('+1 (202) 555-0100')).toBe('https://wa.me/12025550100');
    expect(whatsAppLink('1 202 555 0100')).toBeNull();
  });

  it.each([
    '810 0001',
    '8100 0001 / 8100 0002',
    '8100 0001 ext. 2',
    '0100 0001',
    '00505 8100 0001',
    '+8100 0001',
    '+505 8100 000',
    '+505 8100 00012',
    '+1234567890123456',
    'sin número',
  ])('refuses a number that could open the wrong chat: %s', (value) => {
    expect(whatsAppLink(value)).toBeNull();
  });
});
