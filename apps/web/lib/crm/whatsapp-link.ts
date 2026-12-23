const nicaraguaCode = '505';
/** An explicit `+`, alone or inside a parenthesis, announces a country code. */
const internationalPrefix = /^\(?\s*\+/u;

/**
 * ADR-029 stage A. The `wa.me` address of a WhatsApp contact, or null when the
 * number is not complete enough to open the right chat.
 *
 * Eight digits are a Nicaraguan number: the owner approved it on 2026-12-22
 * because the business only sells in Nicaragua. Any other country has to be
 * written with `+`. The stored value is never changed, and the link carries no
 * text about the customer.
 */
export function whatsAppLink(value: string): string | null {
  const cleaned = value.trim();
  const digits = cleaned.replace(/\D/gu, '');
  if (digits.startsWith('0')) return null;
  if (digits.startsWith(nicaraguaCode) && digits.length === 11) {
    return `https://wa.me/${digits}`;
  }
  if (internationalPrefix.test(cleaned)) {
    // E.164 allows 15 digits. No other country code starts with 505, so a
    // different length there is a mistyped Nicaraguan number.
    const complete =
      digits.length >= 9 &&
      digits.length <= 15 &&
      !digits.startsWith(nicaraguaCode);
    return complete ? `https://wa.me/${digits}` : null;
  }
  return digits.length === 8 ? `https://wa.me/${nicaraguaCode}${digits}` : null;
}
