/**
 * Business days and follow-up times are America/Managua (ADR-027). These
 * helpers derive the offset from the platform's time-zone database instead of
 * hard-coding it.
 */
export const operatingTimeZone = 'America/Managua';

const partsFormat = new Intl.DateTimeFormat('en-CA', {
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
  minute: '2-digit',
  month: '2-digit',
  second: '2-digit',
  timeZone: operatingTimeZone,
  year: 'numeric',
});

function localParts(instant: Date): Record<string, number> {
  return Object.fromEntries(
    partsFormat
      .formatToParts(instant)
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)]),
  );
}

/** `YYYY-MM-DD` of the instant in Managua. */
export function managuaDay(instant: Date): string {
  const parts = localParts(instant);
  return [
    String(parts.year).padStart(4, '0'),
    String(parts.month).padStart(2, '0'),
    String(parts.day).padStart(2, '0'),
  ].join('-');
}

/** `HH:MM` of the instant in Managua. */
export function managuaTime(instant: Date): string {
  const parts = localParts(instant);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

/** Converts a Managua wall-clock date and time to a UTC ISO instant. */
export function managuaInstant(day: string, time: string): string | null {
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(day);
  const timeMatch = /^(\d{2}):(\d{2})$/u.exec(time);
  if (!dayMatch || !timeMatch) return null;
  const wall = Date.UTC(
    Number(dayMatch[1]),
    Number(dayMatch[2]) - 1,
    Number(dayMatch[3]),
    Number(timeMatch[1]),
    Number(timeMatch[2]),
  );
  if (Number.isNaN(wall)) return null;
  const parts = localParts(new Date(wall));
  const observed = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
  );
  const instant = new Date(wall - (observed - wall));
  return managuaDay(instant) === day && managuaTime(instant) === time
    ? instant.toISOString()
    : null;
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export type FollowUpBucket = 'later' | 'overdue' | 'today' | 'week';

/** Same rule as the server summary: by Managua calendar day. */
export function followUpBucket(dueAt: string, now: Date): FollowUpBucket {
  const due = new Date(dueAt);
  if (due.getTime() < now.getTime()) return 'overdue';
  const dueDay = managuaDay(due);
  const today = managuaDay(now);
  if (dueDay === today) return 'today';
  return dueDay <= addDays(today, 7) ? 'week' : 'later';
}

/** Whole days elapsed since an instant, for "días en etapa". */
export function daysSince(instant: string, now: Date): number {
  return Math.max(
    0,
    Math.floor((now.getTime() - new Date(instant).getTime()) / 86_400_000),
  );
}
