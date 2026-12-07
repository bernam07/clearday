import type {
  BridgeSuggestion,
  HolidayOptions,
  PlannedBlock,
  PlannedDay,
} from '../models/calendar.models';
import { dateKeyOffset, pad, parseDate } from './date.utils';

const holidayCache = new Map<string, Record<string, string>>();

export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12);
}

export function holidaysForYear(
  year: number,
  options?: HolidayOptions,
): Record<string, string> {
  const muniKey = options?.municipalHoliday
    ? `${options.municipalHoliday.month}-${options.municipalHoliday.day}-${options.municipalHoliday.name}`
    : 'none';
  const cacheKey = `${year}|${options?.includeCarnival ? '1' : '0'}|${muniKey}`;
  const cached = holidayCache.get(cacheKey);
  if (cached) return cached;

  const easter = easterSunday(year);
  const entries: Array<[string, string]> = [
    [`${year}-01-01`, "New Year's Day"],
    [dateKeyOffset(easter, -2), 'Good Friday'],
    [dateKeyOffset(easter, 0), 'Easter Sunday'],
    [`${year}-04-25`, 'Freedom Day'],
    [`${year}-05-01`, 'Labour Day'],
    [dateKeyOffset(easter, 60), 'Corpus Christi'],
    [`${year}-06-10`, 'Portugal Day'],
    [`${year}-08-15`, 'Assumption Day'],
    [`${year}-10-05`, 'Republic Day'],
    [`${year}-11-01`, "All Saints' Day"],
    [`${year}-12-01`, 'Restoration of Independence'],
    [`${year}-12-08`, 'Immaculate Conception'],
    [`${year}-12-25`, 'Christmas Day'],
  ];

  if (options?.includeCarnival) {
    entries.push([dateKeyOffset(easter, -47), 'Carnival Tuesday']);
  }

  if (options?.municipalHoliday) {
    const { month, day, name } = options.municipalHoliday;
    const dateKey = `${year}-${pad(month)}-${pad(day)}`;
    if (parseDate(dateKey)) {
      entries.push([dateKey, name]);
    }
  }

  const map = Object.fromEntries(entries);
  holidayCache.set(cacheKey, map);
  return map;
}

export function makeBridgeSuggestions(
  year: number,
  plan: Record<string, PlannedDay>,
  options?: HolidayOptions,
): BridgeSuggestion[] {
  const holidays = holidaysForYear(year, options);
  const suggestions = new Map<string, BridgeSuggestion>();

  for (const [holidayDate, holidayName] of Object.entries(holidays)) {
    const holiday = parseDate(holidayDate);
    if (!holiday || [0, 6].includes(holiday.getDay())) continue;

    const candidates = Array.from({ length: 7 }, (_, index) =>
      dateKeyOffset(holiday, index - 3),
    ).filter((date) => {
      const parsed = parseDate(date)!;
      return (
        date !== holidayDate &&
        date.startsWith(`${year}-`) &&
        ![0, 6].includes(parsed.getDay()) &&
        !holidaysForYear(parsed.getFullYear(), options)[date] &&
        !plan[date]
      );
    });

    const combinations: string[][] = candidates.map((date) => [date]);
    for (let first = 0; first < candidates.length; first += 1) {
      for (let second = first + 1; second < candidates.length; second += 1) {
        combinations.push([candidates[first], candidates[second]]);
      }
    }

    for (const leaveDates of combinations) {
      const selected = new Set(leaveDates);
      const isDayOff = (date: string): boolean => {
        const parsed = parseDate(date)!;
        return (
          [0, 6].includes(parsed.getDay()) ||
          !!holidaysForYear(parsed.getFullYear(), options)[date] ||
          !!plan[date] ||
          selected.has(date)
        );
      };

      let daysOff = 1;
      for (const direction of [-1, 1]) {
        for (let offset = 1; offset <= 7; offset += 1) {
          if (!isDayOff(dateKeyOffset(holiday, direction * offset))) break;
          daysOff += 1;
        }
      }

      if (daysOff < 4) continue;
      const key = leaveDates.join(',');
      const suggestion: BridgeSuggestion = { holidayName, holidayDate, leaveDates, daysOff };
      const previous = suggestions.get(key);
      if (!previous || suggestion.daysOff > previous.daysOff) {
        suggestions.set(key, suggestion);
      }
    }
  }

  // Keep the single best bridge option per holiday so cards never look duplicated
  const bestPerHoliday = new Map<string, BridgeSuggestion>();
  for (const candidate of suggestions.values()) {
    const existing = bestPerHoliday.get(candidate.holidayDate);
    if (
      !existing ||
      candidate.daysOff > existing.daysOff ||
      (candidate.daysOff === existing.daysOff &&
        candidate.leaveDates.length < existing.leaveDates.length) ||
      (candidate.daysOff === existing.daysOff &&
        candidate.leaveDates.length === existing.leaveDates.length &&
        candidate.leaveDates[0].localeCompare(existing.leaveDates[0]) < 0)
    ) {
      bestPerHoliday.set(candidate.holidayDate, candidate);
    }
  }

  return [...bestPerHoliday.values()]
    .sort(
      (first, second) =>
        second.daysOff - first.daysOff ||
        first.leaveDates.length - second.leaveDates.length ||
        first.holidayDate.localeCompare(second.holidayDate),
    )
    .slice(0, 8);
}

export function groupPlannedBlocks(
  year: number,
  plan: Record<string, PlannedDay>,
  options?: HolidayOptions,
): PlannedBlock[] {
  const entries = Object.values(plan)
    .filter((entry) => entry.date.startsWith(`${year}-`))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (entries.length === 0) return [];

  const isNonWorking = (dateKey: string): boolean => {
    const parsed = parseDate(dateKey);
    if (!parsed) return false;
    return (
      parsed.getDay() === 0 ||
      parsed.getDay() === 6 ||
      !!holidaysForYear(parsed.getFullYear(), options)[dateKey]
    );
  };

  const blocks: PlannedDay[][] = [];
  for (const entry of entries) {
    const lastBlock = blocks[blocks.length - 1];
    if (!lastBlock) {
      blocks.push([entry]);
      continue;
    }
    const prev = lastBlock[lastBlock.length - 1];
    const prevDate = parseDate(prev.date)!;
    const currDate = parseDate(entry.date)!;
    let connected = prev.type === entry.type;
    if (connected) {
      const cursor = new Date(prevDate);
      cursor.setDate(cursor.getDate() + 1);
      while (cursor < currDate) {
        const key = dateKeyOffset(cursor, 0);
        if (!isNonWorking(key) && !plan[key]) {
          connected = false;
          break;
        }
        cursor.setDate(cursor.getDate() + 1);
      }
    }
    if (connected) {
      lastBlock.push(entry);
    } else {
      blocks.push([entry]);
    }
  }

  return blocks.map((group) => {
    const first = group[0];
    const last = group[group.length - 1];
    let startCursor = parseDate(first.date)!;
    let endCursor = parseDate(last.date)!;

    // Expand backwards across contiguous weekends/holidays
    for (let i = 0; i < 7; i += 1) {
      const prevKey = dateKeyOffset(startCursor, -1);
      if (!isNonWorking(prevKey)) break;
      startCursor = parseDate(prevKey)!;
    }
    // Expand forwards across contiguous weekends/holidays
    for (let i = 0; i < 7; i += 1) {
      const nextKey = dateKeyOffset(endCursor, 1);
      if (!isNonWorking(nextKey)) break;
      endCursor = parseDate(nextKey)!;
    }

    const totalDaysOff =
      Math.round(
        (Date.UTC(endCursor.getFullYear(), endCursor.getMonth(), endCursor.getDate()) -
          Date.UTC(startCursor.getFullYear(), startCursor.getMonth(), startCursor.getDate())) /
          (24 * 60 * 60 * 1000),
      ) + 1;

    return {
      startDate: first.date,
      endDate: last.date,
      workdays: group.length,
      totalDaysOff,
      dates: group.map((d) => d.date),
      type: first.type,
      allApproved: first.type === 'vacation' && group.every((d) => d.approved),
    };
  });
}
