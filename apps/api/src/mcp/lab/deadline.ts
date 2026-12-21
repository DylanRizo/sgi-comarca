// The operator sets one UTC cutoff before deployment. Neither a restart nor a
// cold start grants a new hour. This module also runs before PostgreSQL starts.
export function labDeadline(raw: string | undefined, now = Date.now()): number {
  const cutoff = Date.parse(raw ?? '');
  if (
    !Number.isFinite(cutoff) ||
    new Date(cutoff).toISOString() !== raw ||
    cutoff <= now ||
    cutoff - now > 60 * 60 * 1000
  )
    throw new Error('Missing, invalid or expired lab deadline.');
  return cutoff;
}
