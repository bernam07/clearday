import type {
  CalendarCategory,
  CalendarEvent,
  PartnerOverlay,
  PlannedDay,
  RepeatRule,
  StoredData,
} from '../models/calendar.models';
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

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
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

    const isMultiDay = Boolean(event.endDate && event.endDate > event.date);
    if (event.allDay || isMultiDay) {
      const endAnchor = isMultiDay ? event.endDate! : event.date;
      const nextDay = parseDate(endAnchor) ? dateKeyOffset(parseDate(endAnchor)!, 1) : endAnchor;
      lines.push(`DTSTART;VALUE=DATE:${toIcsDate(event.date)}`);
      lines.push(`DTEND;VALUE=DATE:${toIcsDate(nextDay)}`);
    } else {
      lines.push(`DTSTART:${toIcsDateTime(event.date, event.start)}`);
      lines.push(`DTEND:${addMinutesToIcsDateTime(event.date, event.start, event.duration)}`);
    }

    if (event.repeat !== 'none') {
      const freq = event.repeat.toUpperCase();
      const untilPart = event.repeatUntil
        ? event.allDay || isMultiDay
          ? `;UNTIL=${toIcsDate(event.repeatUntil)}`
          : `;UNTIL=${toIcsDate(event.repeatUntil)}T235959Z`
        : '';
      lines.push(`RRULE:FREQ=${freq}${untilPart}`);
    }

    if (event.exdates?.length) {
      if (event.allDay || isMultiDay) {
        lines.push(`EXDATE;VALUE=DATE:${event.exdates.map(toIcsDate).join(',')}`);
      } else {
        lines.push(
          `EXDATE:${event.exdates.map((d) => toIcsDateTime(d, event.start)).join(',')}`,
        );
      }
    }

    if (typeof event.reminderMinutes === 'number' && event.reminderMinutes >= 0) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(event.title)}`);
      lines.push(
        event.reminderMinutes === 0
          ? 'TRIGGER:PT0S'
          : `TRIGGER:-PT${event.reminderMinutes}M`,
      );
      lines.push('END:VALARM');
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

export function buildOutOfOfficeIcs(days: PlannedDay[], year: number): string {
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClearDay//Out of Office//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:Out of Office ${year}`,
  ];

  for (const day of days) {
    if (!day.date.startsWith(`${year}-`)) continue;
    if (day.type !== 'vacation' && day.type !== 'closure') continue;
    if (day.type === 'vacation' && !day.approved) continue;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:ooo-${day.date}@clearday-pt.web.app`);
    lines.push(`DTSTAMP:${dtStamp}`);
    const label =
      day.note || (day.type === 'vacation' ? 'Out of Office (Vacation)' : 'Office closure');
    lines.push(`SUMMARY:${escapeIcsText(label)}`);
    lines.push('TRANSP:OPAQUE');
    lines.push('X-MICROSOFT-CDO-BUSYSTATUS:OOF');

    if (day.type === 'vacation' && day.portion === 'am') {
      lines.push(`DTSTART:${toIcsDateTime(day.date, '09:00')}`);
      lines.push(`DTEND:${toIcsDateTime(day.date, '13:00')}`);
    } else if (day.type === 'vacation' && day.portion === 'pm') {
      lines.push(`DTSTART:${toIcsDateTime(day.date, '14:00')}`);
      lines.push(`DTEND:${toIcsDateTime(day.date, '18:00')}`);
    } else {
      const nextDay = parseDate(day.date) ? dateKeyOffset(parseDate(day.date)!, 1) : day.date;
      lines.push(`DTSTART;VALUE=DATE:${toIcsDate(day.date)}`);
      lines.push(`DTEND;VALUE=DATE:${toIcsDate(nextDay)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function exportOutOfOfficeIcs(days: PlannedDay[], year: number): void {
  triggerDownload(
    `clearday-ooo-${year}.ics`,
    buildOutOfOfficeIcs(days, year),
    'text/calendar;charset=utf-8',
  );
}

export function exportPartnerDatesJson(year: number, plan: Record<string, PlannedDay>): void {
  const dates = Object.values(plan)
    .filter(
      (entry) =>
        entry.date.startsWith(`${year}-`) &&
        (entry.type === 'vacation' || entry.type === 'closure'),
    )
    .map((entry) => entry.date)
    .sort();
  const payload = {
    kind: 'clearday-partner-dates',
    year,
    label: `Shared ${year} time off`,
    dates,
  };
  triggerDownload(
    `clearday-dates-${year}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
}

export function parsePartnerDatesJson(rawText: string, fallbackYear: number): PartnerOverlay | null {
  try {
    const parsed = JSON.parse(rawText) as {
      kind?: string;
      year?: unknown;
      label?: unknown;
      dates?: unknown;
      plan?: Record<string, { type?: string }>;
    };
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    let rawDates: string[] = [];
    if (Array.isArray(parsed.dates)) {
      rawDates = parsed.dates.filter((d): d is string => typeof d === 'string' && Boolean(parseDate(d)));
    } else if (parsed.plan && typeof parsed.plan === 'object') {
      // Also allow overlaying directly from a full ClearDay backup JSON (extracting only vacation/closure dates)
      rawDates = Object.entries(parsed.plan)
        .filter(([, entry]) => entry?.type === 'vacation' || entry?.type === 'closure')
        .map(([date]) => date)
        .filter((d) => Boolean(parseDate(d)));
    }

    const uniqueDates = [...new Set(rawDates)].sort();
    if (uniqueDates.length === 0) return null;

    const inferredYear =
      typeof parsed.year === 'number' && parsed.year >= 2020 && parsed.year <= 2100
        ? parsed.year
        : Number(uniqueDates[0].slice(0, 4)) || fallbackYear;
    const label =
      typeof parsed.label === 'string' && parsed.label.trim()
        ? parsed.label.trim().slice(0, 40)
        : `Partner (${inferredYear})`;
    return { label, year: inferredYear, dates: uniqueDates };
  } catch {
    return null;
  }
}

function parseIcsDateValue(raw: string): { date: string; time: string | null } | null {
  const value = raw.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly) {
    const key = `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`;
    return parseDate(key) ? { date: key, time: null } : null;
  }
  const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(value);
  if (!dateTime) return null;
  const year = Number(dateTime[1]);
  const month = Number(dateTime[2]);
  const day = Number(dateTime[3]);
  const hours = Number(dateTime[4]);
  const minutes = Number(dateTime[5]);
  const isUtc = Boolean(dateTime[7]);
  const dt = isUtc
    ? new Date(Date.UTC(year, month - 1, day, hours, minutes, 0))
    : new Date(year, month - 1, day, hours, minutes, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return {
    date: localDateKey(dt),
    time: `${pad(dt.getHours())}:${pad(dt.getMinutes())}`,
  };
}

function parseIcsTriggerMinutes(raw: string): number | null {
  const match = /^-?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(raw.trim());
  if (!match) return null;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const mins = Number(match[3] ?? 0);
  const total = days * 1440 + hours * 60 + mins;
  return total >= 0 && total <= 10080 ? total : null;
}

export function parseCalendarIcs(
  rawText: string,
  categories: CalendarCategory[],
): CalendarEvent[] {
  if (!rawText || !rawText.includes('BEGIN:VEVENT')) return [];
  const unfolded = rawText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const categoryByName = new Map(
    categories
      .filter((c) => c.id !== 'holiday')
      .map((c) => [c.name.toLocaleLowerCase('en-GB'), c.id]),
  );
  const fallbackCategoryId =
    categories.find((c) => !['holiday', 'vacation', 'closure'].includes(c.id))?.id ?? 'personal';
  const nowIso = new Date().toISOString();

  const imported: CalendarEvent[] = [];
  let inEvent = false;
  let inAlarm = false;
  let summary = '';
  let description = '';
  let dtStartRaw = '';
  let dtEndRaw = '';
  let rruleRaw = '';
  let categoryRaw = '';
  let exdatesRaw: string[] = [];
  let reminderMinutes: number | null = null;

  const reset = (): void => {
    inAlarm = false;
    summary = '';
    description = '';
    dtStartRaw = '';
    dtEndRaw = '';
    rruleRaw = '';
    categoryRaw = '';
    exdatesRaw = [];
    reminderMinutes = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      reset();
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent && summary.trim() && dtStartRaw) {
        const startParsed = parseIcsDateValue(dtStartRaw);
        if (startParsed) {
          const endParsed = dtEndRaw ? parseIcsDateValue(dtEndRaw) : null;
          const allDay = startParsed.time === null;
          let endDate: string | null = null;
          let duration = 60;

          if (allDay) {
            if (endParsed && endParsed.date > startParsed.date) {
              const endDateObj = parseDate(endParsed.date);
              if (endDateObj) {
                const inclusiveEnd = dateKeyOffset(endDateObj, -1);
                if (inclusiveEnd > startParsed.date) {
                  endDate = inclusiveEnd;
                }
              }
            }
            duration = 0;
          } else if (startParsed.time && endParsed && endParsed.time) {
            const sDate = parseDate(startParsed.date)!;
            const eDate = parseDate(endParsed.date)!;
            const [sh, sm] = startParsed.time.split(':').map(Number);
            const [eh, em] = endParsed.time.split(':').map(Number);
            const startMs = new Date(
              sDate.getFullYear(),
              sDate.getMonth(),
              sDate.getDate(),
              sh,
              sm,
            ).getTime();
            const endMs = new Date(
              eDate.getFullYear(),
              eDate.getMonth(),
              eDate.getDate(),
              eh,
              em,
            ).getTime();
            const diffMins = Math.round((endMs - startMs) / 60000);
            if (diffMins >= 1 && diffMins <= 1440) {
              duration = diffMins;
            } else if (diffMins > 1440 && endParsed.date > startParsed.date) {
              endDate = endParsed.date;
              duration = 0;
            }
          }

          let repeat: RepeatRule = 'none';
          let repeatUntil: string | null = null;
          if (rruleRaw) {
            const parts = Object.fromEntries(
              rruleRaw
                .split(';')
                .map((p) => p.split('='))
                .filter((pair) => pair.length === 2)
                .map(([k, v]) => [k.toUpperCase(), v]),
            );
            const freq = (parts['FREQ'] ?? '').toLowerCase();
            if (['daily', 'weekly', 'monthly', 'yearly'].includes(freq)) {
              repeat = freq as RepeatRule;
              if (parts['UNTIL']) {
                const untilParsed = parseIcsDateValue(parts['UNTIL']);
                if (untilParsed && untilParsed.date >= startParsed.date) {
                  repeatUntil = untilParsed.date;
                }
              }
            }
          }

          const exdates = [
            ...new Set(
              exdatesRaw
                .flatMap((chunk) => chunk.split(','))
                .map((token) => parseIcsDateValue(token)?.date ?? null)
                .filter((d): d is string => Boolean(d)),
            ),
          ]
            .sort()
            .slice(0, 200);

          const matchedCategory =
            categoryByName.get(categoryRaw.trim().toLocaleLowerCase('en-GB')) ?? fallbackCategoryId;
          const isAllDayFinal = allDay || Boolean(endDate);

          imported.push({
            id: crypto.randomUUID(),
            title: unescapeIcsText(summary).trim().slice(0, 80),
            date: startParsed.date,
            endDate,
            categoryId: matchedCategory,
            allDay: isAllDayFinal,
            start: isAllDayFinal ? '' : startParsed.time!,
            duration: isAllDayFinal ? 0 : duration,
            notes: unescapeIcsText(description).trim().slice(0, 500),
            repeat,
            repeatUntil,
            exdates,
            reminderMinutes,
            sourcePlanDate: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }
      inEvent = false;
      reset();
      continue;
    }

    if (!inEvent) continue;
    if (line === 'BEGIN:VALARM') {
      inAlarm = true;
      continue;
    }
    if (line === 'END:VALARM') {
      inAlarm = false;
      continue;
    }

    const colonIndex = line.indexOf(':');
    if (colonIndex <= 0) continue;
    const rawProp = line.slice(0, colonIndex);
    const propName = rawProp.split(';')[0].toUpperCase();
    const propValue = line.slice(colonIndex + 1);

    if (inAlarm) {
      if (propName === 'TRIGGER' && reminderMinutes === null) {
        reminderMinutes = parseIcsTriggerMinutes(propValue);
      }
      continue;
    }

    switch (propName) {
      case 'SUMMARY':
        summary = propValue;
        break;
      case 'DESCRIPTION':
        description = propValue;
        break;
      case 'DTSTART':
        dtStartRaw = propValue;
        break;
      case 'DTEND':
        dtEndRaw = propValue;
        break;
      case 'RRULE':
        rruleRaw = propValue;
        break;
      case 'EXDATE':
        exdatesRaw.push(propValue);
        break;
      case 'CATEGORIES':
        categoryRaw = propValue.split(',')[0] ?? '';
        break;
    }
  }

  return imported.slice(0, 500);
}
