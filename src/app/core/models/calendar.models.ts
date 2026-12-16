import { parseDate } from '../utils/date.utils';
import { holidaysForYear } from '../utils/holidays.utils';

export const DEFAULT_VACATION_YEAR = 2027;
export const STORAGE_KEY = 'clearday-calendar-v2';
export const LEGACY_STORAGE_KEYS = ['plano-calendar-v2', 'plano-ferias-2027'];
export const DURATION_OPTIONS = [10, 30, 60, 120, 180, 240, 300, 360, 480] as const;
export const REMINDER_OPTIONS = [
  { value: null, label: 'No reminder' },
  { value: 0, label: 'At time of event' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
] as const;

export type RepeatRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type RecurrenceScope = 'single' | 'following' | 'all';
export type ThemeMode = 'dark' | 'light' | 'system';
export type PlanType = 'vacation' | 'closure' | 'remote' | 'training' | 'travel' | 'leave';
export type DayPortion = 'full' | 'am' | 'pm';
export type ApprovalStatus = 'draft' | 'requested' | 'approved';

export const VALID_PLAN_TYPES: readonly PlanType[] = [
  'vacation',
  'closure',
  'remote',
  'training',
  'travel',
  'leave',
] as const;

export const PLAN_TYPE_LABELS: Record<PlanType, string> = {
  vacation: 'Vacation',
  closure: 'Office closure',
  remote: 'Remote',
  training: 'Training',
  travel: 'Work trip',
  leave: 'Other leave',
};

export function dayWeight(entry: Pick<PlannedDay, 'type' | 'portion'>): number {
  if (entry.type === 'vacation' && (entry.portion === 'am' || entry.portion === 'pm')) {
    return 0.5;
  }
  return 1;
}

export interface CalendarCategory {
  id: string;
  name: string;
  color: string;
  locked: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  endDate?: string | null;
  categoryId: string;
  allDay: boolean;
  start: string;
  duration: number;
  notes: string;
  repeat: RepeatRule;
  repeatUntil?: string | null;
  exdates?: string[];
  reminderMinutes?: number | null;
  sourcePlanDate?: string | null;
  isHoliday?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CalendarEventOccurrence extends CalendarEvent {
  displayStart: string;
  displayDuration: number;
  occurrenceDate: string;
  occurrenceKey: string;
  spanDayIndex?: number;
  spanDayCount?: number;
}

export interface EventConflict {
  title: string;
  date: string;
}

export interface BridgeSuggestion {
  holidayName: string;
  holidayDate: string;
  leaveDates: string[];
  daysOff: number;
  ratio: number;
  isMultiHoliday?: boolean;
}

export interface PlannedDay {
  date: string;
  year: number;
  type: PlanType;
  portion?: DayPortion;
  status?: ApprovalStatus;
  approved: boolean;
  note: string;
  updatedAt?: string;
}

export interface YearAllowance {
  vacation: number;
  closure: number;
  carryover?: number;
}

export interface MunicipalHoliday {
  name: string;
  month: number;
  day: number;
}

export interface HolidayOptions {
  includeCarnival: boolean;
  includeAzores?: boolean;
  includeMadeira?: boolean;
  municipalHoliday: MunicipalHoliday | null;
}

export interface AppSettings {
  vacationYear: number;
  allowancesByYear: Record<string, YearAllowance>;
  categories: CalendarCategory[];
  hiddenCategoryIds: string[];
  theme: ThemeMode;
  includeCarnival: boolean;
  includeAzores?: boolean;
  includeMadeira?: boolean;
  showSchoolBreaks?: boolean;
  municipalHoliday: MunicipalHoliday | null;
  updatedAt: string;
}

export interface StoredData {
  vacationAllowance?: number;
  closureAllowance?: number;
  allowancesByYear?: Record<string, YearAllowance>;
  vacationYear: number;
  plan: Record<string, PlannedDay>;
  events: CalendarEvent[];
  categories: CalendarCategory[];
  hiddenCategoryIds: string[];
  theme?: ThemeMode;
  includeCarnival?: boolean;
  includeAzores?: boolean;
  includeMadeira?: boolean;
  showSchoolBreaks?: boolean;
  municipalHoliday?: MunicipalHoliday | null;
}

export interface CalendarCell {
  date: string;
  day: number;
  outside: boolean;
}

export interface EventDraft {
  id: string;
  title: string;
  date: string;
  categoryId: string;
  allDay: boolean;
  start: string;
  duration: string;
  customDuration: string;
  notes: string;
  repeat: RepeatRule;
  repeatUntil: string;
}

export interface PlannedBlock {
  startDate: string;
  endDate: string;
  returnDate: string;
  workdays: number;
  totalDaysOff: number;
  dates: string[];
  type: PlanType;
  allApproved: boolean;
  allRequested: boolean;
}

export interface VacationScenario {
  id: string;
  name: string;
  year: number;
  plan: Record<string, PlannedDay>;
  savedAt: string;
}

export interface PartnerOverlay {
  label: string;
  year: number;
  dates: string[];
}

export const DEFAULT_ALLOWANCE: YearAllowance = {
  vacation: 22,
  closure: 5,
  carryover: 0,
};

export const DEFAULT_CATEGORIES: CalendarCategory[] = [
  { id: 'holiday', name: 'Holidays', color: '#e89a45', locked: true },
  { id: 'personal', name: 'Personal', color: '#78be84', locked: false },
  { id: 'work', name: 'Work', color: '#4d79b8', locked: false },
  { id: 'vacation', name: 'Vacation', color: '#7d8ed6', locked: true },
  { id: 'closure', name: 'Office closure', color: '#d19a61', locked: true },
];

export const PORTUGAL_MUNICIPAL_PRESETS: MunicipalHoliday[] = [
  { name: "Lisbon (St. Anthony's Day)", month: 6, day: 13 },
  { name: "Porto (St. John's Day)", month: 6, day: 24 },
  { name: "Braga (St. John's Day)", month: 6, day: 24 },
  { name: 'Coimbra (Queen St. Isabel)', month: 7, day: 4 },
  { name: 'Aveiro (St. Joana)', month: 5, day: 12 },
  { name: 'Faro (City Day)', month: 9, day: 7 },
  { name: 'Setúbal (Bocage Day)', month: 9, day: 15 },
  { name: 'Funchal (City Day)', month: 8, day: 21 },
];

export function defaultCategories(): CalendarCategory[] {
  return DEFAULT_CATEGORIES.map((category) => ({ ...category }));
}

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

function isValidIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 20 &&
    value.length <= 40 &&
    ISO_TIMESTAMP_PATTERN.test(value)
  );
}

function sanitizeDocumentId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[\r\n/\\]+/g, '-');
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned.slice(0, 128);
}

export function normalizeAllowance(value: unknown, fallback: number, max: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.min(max, Math.round(num))) : fallback;
}

export function normalizeAllowancesByYear(
  raw: unknown,
  legacyVacation?: unknown,
  legacyClosure?: unknown,
  fallbackYear = DEFAULT_VACATION_YEAR,
): Record<string, YearAllowance> {
  const result: Record<string, YearAllowance> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [yearKey, value] of Object.entries(raw)) {
      if (Object.keys(result).length >= 30) break;
      if (!/^\d{4}$/.test(yearKey) || !value || typeof value !== 'object') continue;
      const numericYear = Number(yearKey);
      if (numericYear < 2020 || numericYear > 2100) continue;
      const entry = value as Partial<YearAllowance>;
      result[yearKey] = {
        vacation: normalizeAllowance(entry.vacation, DEFAULT_ALLOWANCE.vacation, 60),
        closure: normalizeAllowance(entry.closure, DEFAULT_ALLOWANCE.closure, 30),
        carryover: normalizeAllowance(entry.carryover, 0, 30),
      };
    }
  }
  if (
    Object.keys(result).length === 0 &&
    (legacyVacation !== undefined || legacyClosure !== undefined)
  ) {
    result[String(fallbackYear)] = {
      vacation: normalizeAllowance(legacyVacation, DEFAULT_ALLOWANCE.vacation, 60),
      closure: normalizeAllowance(legacyClosure, DEFAULT_ALLOWANCE.closure, 30),
      carryover: 0,
    };
  }
  return result;
}

export function normalizeTheme(value: unknown): ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function normalizeMunicipalHoliday(raw: unknown): MunicipalHoliday | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<MunicipalHoliday>;
  const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 60) : '';
  const month = Number(candidate.month);
  const day = Number(candidate.day);
  if (!name || !Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  return { name, month, day };
}

export function normalizeCategories(raw: unknown): CalendarCategory[] {
  const source = Array.isArray(raw) ? raw : [];
  const categories = new Map<string, CalendarCategory>();
  const legacyDefaultNames: Record<string, string> = {
    holiday: 'Feriados',
    work: 'Trabalho',
    vacation: 'Férias',
  };
  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<CalendarCategory>;
    const cleanId = sanitizeDocumentId(candidate.id).slice(0, 64);
    if (
      !cleanId ||
      typeof candidate.name !== 'string' ||
      !/^#[\da-f]{6}$/i.test(candidate.color ?? '')
    ) {
      continue;
    }
    const name = candidate.name.trim().slice(0, 30);
    if (!name) continue;
    const defaultCategory = DEFAULT_CATEGORIES.find((category) => category.id === cleanId);
    categories.set(cleanId, {
      id: cleanId,
      name:
        defaultCategory && legacyDefaultNames[cleanId] === name ? defaultCategory.name : name,
      color: candidate.color!,
      locked: defaultCategory?.locked ?? candidate.locked === true,
    });
  }
  for (const builtin of DEFAULT_CATEGORIES) {
    const saved = categories.get(builtin.id);
    categories.set(builtin.id, saved ? { ...saved, locked: builtin.locked } : { ...builtin });
  }
  return [...categories.values()].slice(0, 30);
}

export function normalizePlan(
  raw: unknown,
  holidayOptions?: HolidayOptions,
): Record<string, PlannedDay> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, PlannedDay> = {};
  for (const [date, value] of Object.entries(raw)) {
    const parsed = parseDate(date);
    if (
      !parsed ||
      parsed.getFullYear() < 2020 ||
      parsed.getFullYear() > 2100 ||
      [0, 6].includes(parsed.getDay()) ||
      holidaysForYear(parsed.getFullYear(), holidayOptions)[date]
    ) {
      continue;
    }
    const entry =
      typeof value === 'string' ? { type: value, approved: false, note: '' } : value;
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<PlannedDay>;
    if (!candidate.type || !VALID_PLAN_TYPES.includes(candidate.type)) continue;
    const isVacation = candidate.type === 'vacation';
    const portion: DayPortion =
      isVacation && (candidate.portion === 'am' || candidate.portion === 'pm')
        ? candidate.portion
        : 'full';
    const approved = isVacation && (candidate.approved === true || candidate.status === 'approved');
    const status: ApprovalStatus = !isVacation
      ? 'draft'
      : approved
        ? 'approved'
        : candidate.status === 'requested'
          ? 'requested'
          : 'draft';

    result[date] = {
      date,
      year: parsed.getFullYear(),
      type: candidate.type,
      portion,
      status,
      approved,
      note: typeof candidate.note === 'string' ? candidate.note.trim().slice(0, 120) : '',
      ...(isValidIsoTimestamp(candidate.updatedAt) ? { updatedAt: candidate.updatedAt } : {}),
    };
  }
  return result;
}

export function normalizeEvents(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const validRepeats: RepeatRule[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
  const nowIso = new Date().toISOString();
  return raw.flatMap((item): CalendarEvent[] => {
    if (!item || typeof item !== 'object') return [];
    const event = item as Partial<CalendarEvent>;
    const cleanId = sanitizeDocumentId(event.id);
    const cleanCategoryId = sanitizeDocumentId(event.categoryId).slice(0, 64);
    if (
      !cleanId ||
      typeof event.title !== 'string' ||
      !event.title.trim() ||
      typeof event.date !== 'string' ||
      !parseDate(event.date) ||
      !cleanCategoryId
    ) {
      return [];
    }
    const allDay = event.allDay === true;
    const repeat = validRepeats.includes(event.repeat as RepeatRule)
      ? (event.repeat as RepeatRule)
      : 'none';
    if (
      !allDay &&
      (typeof event.start !== 'string' ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.start) ||
        !Number.isInteger(event.duration) ||
        Number(event.duration) < 1 ||
        Number(event.duration) > 1440)
    ) {
      return [];
    }
    const repeatUntil =
      repeat !== 'none' &&
      typeof event.repeatUntil === 'string' &&
      parseDate(event.repeatUntil) &&
      event.repeatUntil >= event.date
        ? event.repeatUntil
        : null;
    const endDate =
      typeof event.endDate === 'string' &&
      parseDate(event.endDate) &&
      event.endDate > event.date
        ? event.endDate
        : null;
    const exdates = Array.isArray(event.exdates)
      ? [
          ...new Set(
            event.exdates.filter(
              (d): d is string => typeof d === 'string' && Boolean(parseDate(d)),
            ),
          ),
        ]
          .sort()
          .slice(0, 200)
      : [];
    const reminderMinutes =
      typeof event.reminderMinutes === 'number' &&
      Number.isInteger(event.reminderMinutes) &&
      event.reminderMinutes >= 0 &&
      event.reminderMinutes <= 10080
        ? event.reminderMinutes
        : null;
    const sourcePlanDate =
      typeof event.sourcePlanDate === 'string' && parseDate(event.sourcePlanDate)
        ? event.sourcePlanDate
        : null;

    return [
      {
        id: cleanId,
        title: event.title.trim().slice(0, 80),
        date: event.date,
        endDate,
        categoryId: cleanCategoryId,
        allDay,
        start: allDay ? '' : event.start!,
        duration: allDay ? 0 : Number(event.duration),
        notes: typeof event.notes === 'string' ? event.notes.slice(0, 500) : '',
        repeat,
        repeatUntil,
        exdates,
        reminderMinutes,
        sourcePlanDate,
        createdAt: isValidIsoTimestamp(event.createdAt) ? event.createdAt : nowIso,
        updatedAt: isValidIsoTimestamp(event.updatedAt) ? event.updatedAt : nowIso,
      },
    ];
  });
}
