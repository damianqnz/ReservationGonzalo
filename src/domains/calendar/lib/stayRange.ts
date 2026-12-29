/**
 * Range rules of the guest date picker. Days are YYYY-MM-DD; `blocked` holds the
 * nights that cannot be slept in, so the first of a run is still a check-out day.
 */

export interface StayRange {
  from?: string
  to?: string
}

function nightsFree(blocked: ReadonlySet<string>, from: string, to: string): boolean {
  if (blocked.has(from)) return false
  return !Array.from(blocked).some((night) => night > from && night < to)
}

/** A stay that can be confirmed: at least one night. */
export function isCompleteStay({ from, to }: StayRange): boolean {
  return !!from && !!to && to > from
}

/** True when the stay sleeps no blocked night. */
export function isStayFree(blocked: ReadonlySet<string>, { from, to }: StayRange): boolean {
  return !from || nightsFree(blocked, from, to ?? from)
}

/** Whether a day must be disabled, given the current selection. */
export function isUnavailableDay(blocked: ReadonlySet<string>, day: string, from?: string, to?: string): boolean {
  if (!blocked.has(day)) return false
  // The chosen check-out sleeps no night of that day
  if (from && day === to && to > from && nightsFree(blocked, from, to)) return false
  const pickingCheckOut = !!from && (!to || to === from)
  return !(pickingCheckOut && day > from && nightsFree(blocked, from, day))
}

/** The selection after clicking `day`, where `picked` is what the calendar proposes. */
export function nextStayRange(
  blocked: ReadonlySet<string>,
  picked: StayRange,
  day: string,
  current: StayRange,
): StayRange {
  if (isStayFree(blocked, picked)) return picked
  return blocked.has(day) ? current : { from: day, to: day }
}
