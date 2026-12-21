export type ChatGptProducts = 'synthetic-all' | readonly string[];

// Only the isolated synthetic trial needs unrestricted discovery. A missing
// or malformed selection must never turn into a full catalog.
export function chatGptProducts(
  raw: string | undefined,
): ChatGptProducts | null {
  if (raw === 'synthetic-all') return raw;
  if (!raw) return null;
  try {
    const codes: unknown = JSON.parse(raw);
    if (
      !Array.isArray(codes) ||
      codes.length === 0 ||
      codes.length > 5 ||
      !codes.every(
        (code: unknown) =>
          typeof code === 'string' &&
          code.length > 0 &&
          code.length <= 64 &&
          code === code.trim() &&
          !code.includes('\0'),
      ) ||
      new Set(codes).size !== codes.length
    )
      return null;
    return Object.freeze(codes);
  } catch {
    return null;
  }
}
