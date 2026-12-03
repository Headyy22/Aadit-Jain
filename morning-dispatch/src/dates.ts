export const TZ = "Europe/London";

function parts(d: Date, opts: Intl.DateTimeFormatOptions) {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", ...opts }).formatToParts(d))
    out[p.type] = p.value;
  return out;
}

/** YYYY-MM-DD in London. */
export function londonDate(d: Date): string {
  const p = parts(d, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${p.year}-${p.month}-${p.day}`;
}
export function londonHM(d: Date): { h: number; m: number } {
  const p = parts(d, { hour: "2-digit", minute: "2-digit" });
  return { h: Number(p.hour), m: Number(p.minute) };
}
export function londonStamp(d: Date): string {
  const p = parts(d, { hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
  return `${p.hour}:${p.minute} ${p.timeZoneName}`;
}
export function dateline(d: Date): string {
  const p = parts(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `London, ${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

export const MAX_AGE_HOURS = 48;
const SKEW_MS = 6 * 3600e3;

/** An item is fresh if it has a parseable timestamp no older than maxHours (and not implausibly in the future). */
export function isFresh(published: string | undefined, now: Date, maxHours = MAX_AGE_HOURS): boolean {
  if (!published) return false;
  const t = Date.parse(published);
  if (Number.isNaN(t)) return false;
  const age = now.getTime() - t;
  return age <= maxHours * 3600e3 && age >= -SKEW_MS;
}

export function filterFresh<T extends { published?: string }>(items: T[], now: Date, maxHours = MAX_AGE_HOURS) {
  const kept: T[] = [], rejected: T[] = [];
  for (const it of items) (isFresh(it.published, now, maxHours) ? kept : rejected).push(it);
  return { kept, rejected };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const utcDay = (iso: string) => Date.parse(iso + "T00:00:00Z");

/** "closes 14 Dec" when ending within 14 days, "to 14 Mar 2027" otherwise, null once ended. */
export function formatUntil(endISO: string, todayISO: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endISO) || Number.isNaN(utcDay(endISO))) return null;
  const days = Math.round((utcDay(endISO) - utcDay(todayISO)) / 86400e3);
  if (days < 0) return null;
  const [y, m, d] = endISO.split("-").map(Number);
  return days <= 14 ? `closes ${d} ${MON[m - 1]}` : `to ${d} ${MON[m - 1]} ${y}`;
}
