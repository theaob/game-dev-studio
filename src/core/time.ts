import { lng } from '../i18n';

export const START_YEAR = 1985;
export const END_YEAR = 2025;
export const WEEKS_PER_MONTH = 4;
export const WEEKS_PER_YEAR = 48;
export const TOTAL_WEEKS = (END_YEAR - START_YEAR + 1) * WEEKS_PER_YEAR;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** Short month name in the player's language (0 = January). */
export function monthName(month: number): string {
  return (lng() === 'tr' ? MONTHS_TR : MONTHS)[month];
}

export function yearOf(week: number): number {
  return START_YEAR + Math.floor(week / WEEKS_PER_YEAR);
}

/** Fractional year, e.g. 1990.5 halfway through 1990. */
export function yearFraction(week: number): number {
  return START_YEAR + week / WEEKS_PER_YEAR;
}

export function formatDate(week: number): string {
  const month = Math.floor((week % WEEKS_PER_YEAR) / WEEKS_PER_MONTH);
  const w = (week % WEEKS_PER_MONTH) + 1;
  return `${monthName(month)} ${yearOf(week)} · ${lng() === 'tr' ? 'H' : 'W'}${w}`;
}

export function formatShortDate(week: number): string {
  const month = Math.floor((week % WEEKS_PER_YEAR) / WEEKS_PER_MONTH);
  return `${monthName(month)} ${yearOf(week)}`;
}

/**
 * The week the market is at. After the last year (a studio that keeps playing for high
 * scores) nothing moves on: no new platforms, prices or expectations, just as they were
 * when the timeline ended.
 */
export function marketWeek(week: number): number {
  return Math.min(week, TOTAL_WEEKS);
}
