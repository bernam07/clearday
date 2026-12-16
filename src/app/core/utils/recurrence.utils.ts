import type {
  CalendarEvent,
  CalendarEventOccurrence,
  EventConflict,
} from '../models/calendar.models';
import { dateKeyOffset, daysInMonthOf, localDateKey, parseDate, pad } from './date.utils';

export function recurringOccurrenceDate(event: CalendarEvent, dateKey: string): string | null {
  const eventDate = parseDate(event.date);
  const occurrenceDate = parseDate(dateKey);
  if (!eventDate || !occurrenceDate || dateKey < event.date) return null;
  if (event.repeatUntil && dateKey > event.repeatUntil) return null;
  if (event.exdates?.includes(dateKey)) return null;

  const dayDifference = Math.round(
    (Date.UTC(occurrenceDate.getFullYear(), occurrenceDate.getMonth(), occurrenceDate.getDate()) -
      Date.UTC(eventDate.getFullYear(), eventDate.getMonth(), eventDate.getDate())) /
      (24 * 60 * 60 * 1000),
  );

  let occurs = false;
  switch (event.repeat) {
    case 'daily':
      occurs = true;
      break;
    case 'weekly':
      occurs = dayDifference % 7 === 0;
      break;
    case 'monthly': {
      // Clamp day-of-month for shorter months (e.g., 31st -> 28th/29th in February)
      const maxDay = daysInMonthOf(occurrenceDate.getFullYear(), occurrenceDate.getMonth());
      const targetDay = Math.min(eventDate.getDate(), maxDay);
      occurs = occurrenceDate.getDate() === targetDay;
      break;
    }
    case 'yearly': {
      const maxDay = daysInMonthOf(occurrenceDate.getFullYear(), eventDate.getMonth());
      const targetDay = Math.min(eventDate.getDate(), maxDay);
      occurs =
        occurrenceDate.getMonth() === eventDate.getMonth() &&
        occurrenceDate.getDate() === targetDay;
      break;
    }
    default:
      occurs = dateKey === event.date;
  }

  return occurs ? dateKey : null;
}

export function eventSpanDays(event: CalendarEvent): number {
  if (!event.endDate || event.endDate <= event.date) return 1;
  const start = parseDate(event.date);
  const end = parseDate(event.endDate);
  if (!start || !end) return 1;
  const diff = Math.round(
    (Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) -
      Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) /
      (24 * 60 * 60 * 1000),
  );
  return Math.max(1, Math.min(366, diff + 1));
}

export function eventOccurrencesForDate(
  event: CalendarEvent,
  date: string,
): CalendarEventOccurrence[] {
  const requestedDate = parseDate(date);
  if (!requestedDate) return [];

  const spanDays = eventSpanDays(event);
  if (event.allDay || spanDays > 1) {
    const results: CalendarEventOccurrence[] = [];
    for (let offset = 0; offset < spanDays; offset++) {
      const candidateStart = offset === 0 ? date : dateKeyOffset(requestedDate, -offset);
      const occurrenceDate = recurringOccurrenceDate(event, candidateStart);
      if (!occurrenceDate) continue;
      results.push({
        ...event,
        allDay: true,
        displayStart: '',
        displayDuration: 0,
        occurrenceDate,
        occurrenceKey: `${event.id}::${occurrenceDate}::day${offset}`,
        spanDayIndex: offset,
        spanDayCount: spanDays,
      });
    }
    return results;
  }

  const [hours, minutes] = event.start.split(':').map(Number);
  const eventStart = hours * 60 + minutes;
  const eventEnd = eventStart + event.duration;
  const startDates =
    eventEnd > 24 * 60 ? [dateKeyOffset(requestedDate, -1), date] : [date];

  const results: CalendarEventOccurrence[] = [];
  for (const startDate of startDates) {
    const occurrenceDate = recurringOccurrenceDate(event, startDate);
    if (!occurrenceDate) continue;
    const baseDate = parseDate(occurrenceDate);
    if (!baseDate) continue;

    const dayOffset = Math.round(
      (Date.UTC(requestedDate.getFullYear(), requestedDate.getMonth(), requestedDate.getDate()) -
        Date.UTC(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate())) /
        (24 * 60 * 60 * 1000),
    );
    const dayStart = dayOffset * 24 * 60;
    const segmentStart = Math.max(eventStart, dayStart);
    const segmentEnd = Math.min(eventEnd, dayStart + 24 * 60);
    if (segmentStart >= segmentEnd) continue;

    const startOfDay = segmentStart - dayStart;
    const displayStart = `${pad(Math.floor(startOfDay / 60))}:${pad(startOfDay % 60)}`;
    results.push({
      ...event,
      displayStart,
      displayDuration: segmentEnd - segmentStart,
      occurrenceDate,
      occurrenceKey: `${event.id}::${occurrenceDate}::${displayStart}`,
    });
  }

  return results;
}

export function occurrenceDatesBetween(event: CalendarEvent, from: string, to: string): string[] {
  const start = parseDate(from);
  const end = parseDate(to);
  if (!start || !end || end < start) return [];
  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && dates.length < 370) {
    const dateKey = localDateKey(cursor);
    if (recurringOccurrenceDate(event, dateKey)) dates.push(dateKey);
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export function repeatCheckEnd(event: CalendarEvent): string {
  const start = parseDate(event.date)!;
  const oneYearOut = new Date(start.getFullYear() + 1, start.getMonth(), start.getDate(), 12);
  const maxDate = localDateKey(oneYearOut);
  return event.repeatUntil && event.repeatUntil < maxDate ? event.repeatUntil : maxDate;
}

export function occurrenceTimeRange(
  occurrence: CalendarEventOccurrence,
): { start: number; end: number } {
  if (occurrence.allDay) return { start: 0, end: 24 * 60 };
  const start =
    Number(occurrence.displayStart.slice(0, 2)) * 60 +
    Number(occurrence.displayStart.slice(3, 5));
  return { start, end: start + occurrence.displayDuration };
}

export function findConflictingEvents(
  draft: CalendarEvent,
  existingEvents: CalendarEvent[],
  ignoreEventId?: string,
): EventConflict[] {
  const end = draft.repeat === 'none' ? draft.date : repeatCheckEnd(draft);
  const conflicts = new Map<string, EventConflict>();
  const startDates =
    draft.repeat === 'none' ? [draft.date] : occurrenceDatesBetween(draft, draft.date, end);

  for (const date of startDates) {
    const parsedDate = parseDate(date);
    if (!parsedDate) continue;
    const span = eventSpanDays(draft);
    const offsets =
      span > 1
        ? Array.from({ length: Math.min(span, 60) }, (_, idx) => idx)
        : !draft.allDay && draft.duration > 0
          ? [0, 1]
          : [0];
    for (const dayOffset of offsets) {
      const collisionDate = dayOffset === 0 ? date : dateKeyOffset(parsedDate, dayOffset);
      const candidateOccurrences = eventOccurrencesForDate(draft, collisionDate);
      if (candidateOccurrences.length === 0) continue;

      for (const other of existingEvents) {
        if (other.id === ignoreEventId) continue;
        const otherOccurrences = eventOccurrencesForDate(other, collisionDate);
        if (otherOccurrences.length === 0) continue;

        for (const cand of candidateOccurrences) {
          const candRange = occurrenceTimeRange(cand);
          for (const otherOcc of otherOccurrences) {
            const otherRange = occurrenceTimeRange(otherOcc);
            if (candRange.start < otherRange.end && otherRange.start < candRange.end) {
              if (!conflicts.has(other.id)) {
                conflicts.set(other.id, { title: other.title, date: collisionDate });
              }
            }
          }
        }
      }
    }
  }

  return [...conflicts.values()];
}
