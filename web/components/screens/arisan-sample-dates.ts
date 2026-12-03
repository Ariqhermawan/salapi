// Example Arisan rooms are dated from today, so each sample state stays coherent
// whenever it is opened (a countdown never sits at zero, an open room's join
// deadline is never in the past). Dates are read in the room's own timezone.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function todayIn(timeZone: string, now: number) {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now).split("-").map(Number);
  return { year, month, day };
}

/** The calendar day `offset` days from today in `timeZone`, as UTC midnight of that day. */
function dayFrom(offset: number, timeZone: string, now: number) {
  const { year, month, day } = todayIn(timeZone, now);
  return new Date(Date.UTC(year, month - 1, day + offset));
}

/** "8 Dec 2026" */
export function sampleDay(offset: number, timeZone = "Asia/Manila", now = Date.now()) {
  const date = dayFrom(offset, timeZone, now);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "8 Dec" */
export function sampleShortDay(offset: number, timeZone = "Asia/Manila", now = Date.now()) {
  const date = dayFrom(offset, timeZone, now);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/** The moment `offset` days from today at `hour:minute` in a zone `utcOffsetHours` from UTC. */
export function sampleMoment(offset: number, hour: number, minute: number, utcOffsetHours: number, timeZone = "Asia/Manila", now = Date.now()) {
  const date = dayFrom(offset, timeZone, now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour - utcOffsetHours, minute);
}

/** Replace `{d3}` with "6 Dec 2026" and `{s3}` with "6 Dec" (days from today). */
export function withSampleDates(text: string, timeZone = "Asia/Manila", now = Date.now()) {
  return text.replace(/\{([ds])(-?\d+)\}/g, (_match, kind: string, offset: string) =>
    kind === "d" ? sampleDay(Number(offset), timeZone, now) : sampleShortDay(Number(offset), timeZone, now));
}
