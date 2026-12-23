export function formatZonedDay(date: Date, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
    throw new Error(`Could not format a calendar day for ${timeZone}.`);
  }
  return formatted;
}

function timezoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "0";
  const hour = Number(value("hour")) % 24;
  const asUtc = Date.UTC(
    Number(value("year")),
    Number(value("month")) - 1,
    Number(value("day")),
    hour,
    Number(value("minute")),
    Number(value("second"))
  );
  return asUtc - date.getTime();
}

/** UTC instant of local midnight on a civil day. */
export function zonedStartUtc(day: string, timeZone: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error(`Expected YYYY-MM-DD, received ${day}.`);
  }
  const [year, month, date] = day.split("-").map(Number);
  const utcGuess = new Date(Date.UTC(year, month - 1, date, 0, 0, 0));
  const offset = timezoneOffsetMs(utcGuess, timeZone);
  let start = new Date(utcGuess.getTime() - offset);
  const corrected = timezoneOffsetMs(start, timeZone);
  if (corrected !== offset) {
    start = new Date(utcGuess.getTime() - corrected);
  }
  return start;
}

export function addCivilDays(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + delta)).toISOString().slice(0, 10);
}

/** Completed local days, oldest first, excluding today. */
export function completedLocalDays(now: Date, timeZone: string, count: number): string[] {
  const today = formatZonedDay(now, timeZone);
  const days: string[] = [];
  for (let offset = count; offset >= 1; offset -= 1) {
    days.push(addCivilDays(today, -offset));
  }
  return days;
}

export function withinHours(publishedAt: string, now: Date, days: number): boolean {
  const published = Date.parse(publishedAt);
  if (Number.isNaN(published)) return false;
  const windowMs = days * 24 * 60 * 60 * 1000;
  return published <= now.getTime() && now.getTime() - published <= windowMs;
}
