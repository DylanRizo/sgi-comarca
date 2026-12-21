export type ChatGptProducts =
  'synthetic-all' | 'staging-available' | readonly string[];

// The staging selection also requires a matching, bounded window.
export function chatGptProducts(
  raw: string | undefined,
): ChatGptProducts | null {
  if (raw === 'synthetic-all' || raw === 'staging-available') return raw;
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
