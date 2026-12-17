// Date ranges in Managua time (UTC−6 all year, no daylight saving).

const MANAGUA_OFFSET_MS = 6 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** [from, to) of the Managua calendar day that contains `date`. */
export function managuaDayRange(date: Date = new Date()): { from: Date; to: Date } {
  const local = date.getTime() - MANAGUA_OFFSET_MS
  const start = Math.floor(local / DAY_MS) * DAY_MS + MANAGUA_OFFSET_MS
  return { from: new Date(start), to: new Date(start + DAY_MS) }
}
