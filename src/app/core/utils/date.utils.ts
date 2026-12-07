import type { CalendarCell } from '../models/calendar.models';

export const MONTH_FORMAT = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
});

export const MONTH_ONLY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
});

export const LONG_DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export const SHORT_DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
});

export function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function monthStart(dateKey: string): Date {
  const [year, month] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, 1, 12);
}

export function parseDate(dateKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

export function weekStart(dateKey: string): Date {
  const date = parseDate(dateKey) ?? new Date();
  const dayOffset = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - dayOffset, 12);
}

export function dateKeyOffset(date: Date, offset: number): string {
  const moved = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
  return localDateKey(moved);
}

export function isWeekendDate(dateKey: string): boolean {
  const parsed = parseDate(dateKey);
  return !!parsed && (parsed.getDay() === 0 || parsed.getDay() === 6);
}

export function daysInMonthOf(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function makeMonthCells(month: Date): CalendarCell[] {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const leadingDays = (new Date(year, monthIndex, 1, 12).getDay() + 6) % 7;
  const totalDays = daysInMonthOf(year, monthIndex);
  const cellCount = Math.ceil((leadingDays + totalDays) / 7) * 7;
  return Array.from({ length: cellCount }, (_, index) => {
    const day = index - leadingDays + 1;
    if (day < 1 || day > totalDays) return { date: '', day: 0, outside: true };
    return { date: `${year}-${pad(monthIndex + 1)}-${pad(day)}`, day, outside: false };
  });
}

export function formatTimeEnd(start: string, duration: number): string {
  const [hours, minutes] = start.split(':').map(Number);
  const total = hours * 60 + minutes + duration;
  const end = total % (24 * 60);
  const formatted = `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
  return total >= 24 * 60 ? `${formatted} (+1 day)` : formatted;
}

export function capitalize(value: string): string {
  return value.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase('en-GB'));
}

export function dateRangeKeys(fromKey: string, toKey: string): string[] {
  const start = parseDate(fromKey);
  const end = parseDate(toKey);
  if (!start || !end) return [];
  const [first, last] = start <= end ? [start, end] : [end, start];
  const result: string[] = [];
  const cursor = new Date(first);
  while (cursor <= last && result.length < 90) {
    result.push(localDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}
