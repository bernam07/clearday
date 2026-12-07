import type { CalendarCategory, CalendarEvent, StoredData } from '../models/calendar.models';
import { dateKeyOffset, localDateKey, pad, parseDate } from './date.utils';

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function exportBackupJson(data: StoredData): void {
  const today = localDateKey(new Date());
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    ...data,
  };
  triggerDownload(
    `clearday-backup-${today}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
}

export function parseBackupJson(rawText: string): Partial<StoredData> | null {
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Partial<StoredData>;
  } catch {
    return null;
  }
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function toIcsDate(dateKey: string): string {
  return dateKey.replace(/-/g, '');
}

function toIcsDateTime(dateKey: string, time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return `${toIcsDate(dateKey)}T${pad(hours)}${pad(minutes)}00`;
}

function addMinutesToIcsDateTime(dateKey: string, time: string, duration: number): string {
  const base = parseDate(dateKey);
  if (!base) return toIcsDateTime(dateKey, time);
  const [hours, minutes] = time.split(':').map(Number);
  const dt = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    hours,
    minutes + duration,
  );
  return `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
}

export function buildCalendarIcs(
  events: CalendarEvent[],
  categories: CalendarCategory[],
): string {
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClearDay//Calendar & Vacation Planner//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:ClearDay',
  ];

  for (const event of events) {
    if (event.isHoliday) continue;
    const safeUid = event.id.replace(/[\r\n\s]+/g, '-').slice(0, 128);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${safeUid}@clearday-pt.web.app`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
    const catName = categoryMap.get(event.categoryId);
    if (catName) lines.push(`CATEGORIES:${escapeIcsText(catName)}`);
    if (event.notes) lines.push(`DESCRIPTION:${escapeIcsText(event.notes)}`);

    if (event.allDay) {
      const nextDay = parseDate(event.date) ? dateKeyOffset(parseDate(event.date)!, 1) : event.date;
      lines.push(`DTSTART;VALUE=DATE:${toIcsDate(event.date)}`);
      lines.push(`DTEND;VALUE=DATE:${toIcsDate(nextDay)}`);
    } else {
      lines.push(`DTSTART:${toIcsDateTime(event.date, event.start)}`);
      lines.push(`DTEND:${addMinutesToIcsDateTime(event.date, event.start, event.duration)}`);
    }

    if (event.repeat !== 'none') {
      const freq = event.repeat.toUpperCase();
      const untilPart = event.repeatUntil
        ? event.allDay
          ? `;UNTIL=${toIcsDate(event.repeatUntil)}`
          : `;UNTIL=${toIcsDate(event.repeatUntil)}T235959Z`
        : '';
      lines.push(`RRULE:FREQ=${freq}${untilPart}`);
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportCalendarIcs(
  events: CalendarEvent[],
  categories: CalendarCategory[],
): void {
  const today = localDateKey(new Date());
  triggerDownload(
    `clearday-calendar-${today}.ics`,
    buildCalendarIcs(events, categories),
    'text/calendar;charset=utf-8',
  );
}
