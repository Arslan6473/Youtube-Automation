/** Offset of `timeZone` from UTC, in minutes, at a given instant. */
function offsetMinutes(at: Date, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

export function isTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** UTC instant of a wall-clock time. Re-reads the offset once so DST changes resolve correctly. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const naive = new Date(`${date}T${time.slice(0, 5)}:00Z`).getTime();
  const guess = new Date(naive - offsetMinutes(new Date(naive), timeZone) * 60000);
  return new Date(naive - offsetMinutes(guess, timeZone) * 60000);
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export type Slot = { date: string; publishAt: Date };

/**
 * The next publishing slot that still leaves `leadMinutes` for rendering and uploading.
 * `date` is the local calendar day and is the idempotency key for daily production.
 */
export function nextSlot(now: Date, publishTime: string, timeZone: string, leadMinutes = 60): Slot {
  let date = localDate(now, timeZone);
  for (let i = 0; i < 3; i++) {
    const publishAt = zonedToUtc(date, publishTime, timeZone);
    if (publishAt.getTime() - now.getTime() >= leadMinutes * 60000) return { date, publishAt };
    date = addDays(date, 1);
  }
  throw new Error("Could not find a publishing slot");
}
