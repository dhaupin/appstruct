import { parseStamp, stamp, stampProblem } from 'timestruct'

/**
 * The day a row is filed under.
 *
 * The process's own clock is read as a timestruct stamp, and the day comes from
 * that stamp's `date` - the calendar day in the zone the stamp names. A UTC ISO
 * string answers the wrong day for part of every evening: at 01:30Z it is
 * already the 28th while the person filing the row is having dinner on the 27th
 * in New York. `wall` pins the reading; a string that is not a stamp is refused
 * rather than guessed at.
 */
export function dayOf(wall?: string): string {
  const text = wall ?? stamp()
  const problem = stampProblem(text)
  if (problem !== null) throw new Error(problem)
  const parsed = parseStamp(text)
  if (parsed === null) throw new Error(`wall is not a stamp: ${text}`)
  return parsed.date
}
