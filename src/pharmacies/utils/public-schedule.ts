import type { Pharmacy } from '../models/Pharmacy';
import { dailySpans } from './availability';

type Span = [number, number];
type Schedule = Pick<Pharmacy, 'weeklyHours' | 'open24Hours' | 'specialHours'>;
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const clock = (value: number) => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
const intervals = (spans: Span[]) => spans.map(([start, end]) => ({ opensAt: clock(start), closesAt: clock(end) }));

function mergeSpans(spans: Span[]): Span[] {
  const merged: Span[] = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** A duty starts at 08:00 and ends at 08:00 the next calendar date. */
export function buildPublicSchedule(pharmacy: Schedule, year: number, month: number, dutyDates: string[]) {
  const duty = new Set(dutyDates);
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => {
    const instant = new Date(Date.UTC(year, month - 1, index + 1));
    const date = dateKey(instant);
    const previous = dateKey(new Date(Date.UTC(year, month - 1, index)));
    const weekday = (instant.getUTCDay() + 6) % 7 + 1;
    const regular = dailySpans(pharmacy, date, weekday);
    const guard: Span[] = [];
    if (duty.has(previous)) guard.push([0, 480]);
    if (duty.has(date)) guard.push([480, 1440]);
    return { date, special: Boolean(pharmacy.specialHours?.some(row => row.date === date)),
      intervals: intervals(mergeSpans([...regular, ...guard])),
      dutyIntervals: intervals(mergeSpans(guard)),
    };
  });
}
