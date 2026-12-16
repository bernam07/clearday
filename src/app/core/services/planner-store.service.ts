import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  AppSettings,
  CalendarCategory,
  CalendarCell,
  CalendarEvent,
  CalendarEventOccurrence,
  DEFAULT_ALLOWANCE,
  DEFAULT_CATEGORIES,
  DEFAULT_VACATION_YEAR,
  HolidayOptions,
  LEGACY_STORAGE_KEYS,
  MunicipalHoliday,
  PlanType,
  PlannedDay,
  RecurrenceScope,
  STORAGE_KEY,
  StoredData,
  ThemeMode,
  YearAllowance,
  defaultCategories,
  normalizeAllowance,
  normalizeAllowancesByYear,
  normalizeCategories,
  normalizeEvents,
  normalizeMunicipalHoliday,
  normalizePlan,
  normalizeTheme,
} from '../models/calendar.models';
import {
  LONG_DATE_FORMAT,
  MONTH_FORMAT,
  MONTH_ONLY_FORMAT,
  SHORT_DATE_FORMAT,
  capitalize,
  dateKeyOffset,
  dateRangeKeys,
  isWeekendDate,
  localDateKey,
  makeMonthCells,
  monthStart,
  parseDate,
  weekStart,
} from '../utils/date.utils';
import {
  groupPlannedBlocks,
  holidaysForYear,
  makeBridgeSuggestions,
} from '../utils/holidays.utils';
import { eventOccurrencesForDate } from '../utils/recurrence.utils';
import { BatchSyncOperations, FirebaseService } from './firebase.service';

export interface VacationMonthViewModel {
  month: number;
  name: string;
  cells: Array<{
    date: string;
    day: number;
    outside: boolean;
    weekend: boolean;
    holidayName: string | null;
    canPlan: boolean;
    entry: PlannedDay | null;
    ariaLabel: string;
  }>;
}

export interface ConfirmPrompt {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export interface NoticeAction {
  label: string;
  onAction: () => void;
}

export interface GlobalSearchResult {
  key: string;
  title: string;
  date: string;
  endDate: string | null;
  categoryId: string;
  timeLabel: string;
  isHoliday: boolean;
  notes: string;
  event: CalendarEvent | null;
}

const LOCAL_MODE_KEY = 'clearday-local-mode';
const COLOR_SCHEME_KEY = 'color-scheme';

@Injectable({ providedIn: 'root' })
export class PlannerStoreService {
  readonly firebase = inject(FirebaseService);
  private readonly destroyRef = inject(DestroyRef);

  readonly categories = signal<CalendarCategory[]>(defaultCategories());
  readonly events = signal<CalendarEvent[]>([]);
  readonly plan = signal<Record<string, PlannedDay>>({});
  readonly hiddenCategoryIds = signal<string[]>([]);
  readonly allowancesByYear = signal<Record<string, YearAllowance>>({});
  readonly vacationYear = signal(DEFAULT_VACATION_YEAR);
  readonly theme = signal<ThemeMode>(this.readStoredColorScheme());
  readonly includeCarnival = signal(false);
  readonly municipalHoliday = signal<MunicipalHoliday | null>(null);

  readonly activeTab = signal<'calendar' | 'vacations'>('calendar');
  readonly calendarView = signal<'month' | 'week' | 'agenda'>('month');
  readonly planMode = signal<PlanType>('vacation');
  readonly selectedDate = signal(localDateKey(new Date()));
  readonly visibleMonth = signal(monthStart(localDateKey(new Date())));
  readonly searchQuery = signal('');
  readonly notice = signal('');
  readonly noticeTone = signal<NoticeTone>('info');
  readonly noticeAction = signal<NoticeAction | null>(null);
  readonly saveError = signal(false);
  readonly localModeEnabled = signal(this.readLocalModePreference());
  readonly lastClickedPlanDate = signal<string | null>(null);
  readonly pendingConfirm = signal<ConfirmPrompt | null>(null);
  readonly notificationPermission = signal<NotificationPermission | 'unsupported'>(
    this.readNotificationPermission(),
  );

  readonly vacationYears = Array.from(
    { length: 10 },
    (_, index) => new Date().getFullYear() - 1 + index,
  );

  readonly holidayOptions = computed<HolidayOptions>(() => ({
    includeCarnival: this.includeCarnival(),
    municipalHoliday: this.municipalHoliday(),
  }));

  readonly isCheckingAuth = computed(
    () =>
      this.firebase.isConfigured &&
      !this.firebase.authReady() &&
      !this.localModeEnabled(),
  );

  readonly showAuthGate = computed(
    () =>
      this.firebase.isConfigured &&
      this.firebase.authReady() &&
      !this.firebase.user() &&
      !this.localModeEnabled(),
  );

  readonly categoryMap = computed(() => {
    const map = new Map<string, CalendarCategory>();
    for (const cat of this.categories()) {
      map.set(cat.id, cat);
    }
    return map;
  });

  readonly hiddenCategorySet = computed(() => new Set(this.hiddenCategoryIds()));

  readonly monthLabel = computed(() => capitalize(MONTH_FORMAT.format(this.visibleMonth())));

  readonly monthCells = computed<CalendarCell[]>(() => makeMonthCells(this.visibleMonth()));

  readonly weekCells = computed<CalendarCell[]>(() => {
    const start = weekStart(this.selectedDate());
    return Array.from({ length: 7 }, (_, index) => {
      const date = dateKeyOffset(start, index);
      const parsed = parseDate(date)!;
      return { date, day: parsed.getDate(), outside: false };
    });
  });

  readonly calendarHeading = computed(() => {
    if (this.calendarView() !== 'week') return this.monthLabel();
    const dates = this.weekCells();
    const first = parseDate(dates[0].date)!;
    const last = parseDate(dates[6].date)!;
    const sameMonth = first.getMonth() === last.getMonth();
    const dateRange = sameMonth
      ? `${first.getDate()}–${SHORT_DATE_FORMAT.format(last)}`
      : `${SHORT_DATE_FORMAT.format(first)}–${SHORT_DATE_FORMAT.format(last)}`;
    return `${dateRange} ${last.getFullYear()}`;
  });

  readonly selectedDateLabel = computed(() => {
    const date = parseDate(this.selectedDate());
    return date ? capitalize(LONG_DATE_FORMAT.format(date)) : '—';
  });

  readonly visibleEventsByDate = computed(() => {
    const map = new Map<string, CalendarEventOccurrence[]>();
    const activeCells =
      this.calendarView() === 'week' ? this.weekCells() : this.monthCells();
    const dateKeys = new Set<string>(
      activeCells.filter((cell) => !cell.outside).map((cell) => cell.date),
    );
    dateKeys.add(this.selectedDate());

    const query = this.searchQuery().trim().toLocaleLowerCase('en-GB');
    const hidden = this.hiddenCategorySet();
    const allEvents = this.events();
    const holidayOpts = this.holidayOptions();
    const holidayVisible = !hidden.has('holiday');

    for (const date of dateKeys) {
      const dayEvents: CalendarEventOccurrence[] = [];
      for (const event of allEvents) {
        if (hidden.has(event.categoryId)) continue;
        const occurrences = eventOccurrencesForDate(event, date);
        for (const occ of occurrences) {
          if (
            query &&
            !occ.title.toLocaleLowerCase('en-GB').includes(query) &&
            !occ.notes.toLocaleLowerCase('en-GB').includes(query)
          ) {
            continue;
          }
          dayEvents.push(occ);
        }
      }

      if (holidayVisible) {
        const holiday = holidaysForYear(Number(date.slice(0, 4)), holidayOpts)[date];
        if (holiday && (!query || holiday.toLocaleLowerCase('en-GB').includes(query))) {
          dayEvents.push({
            id: `holiday-${date}`,
            title: holiday,
            date,
            categoryId: 'holiday',
            allDay: true,
            start: '',
            duration: 0,
            notes: '',
            repeat: 'none',
            isHoliday: true,
            displayStart: '',
            displayDuration: 0,
            occurrenceDate: date,
            occurrenceKey: `holiday-${date}`,
          });
        }
      }

      dayEvents.sort(
        (first, second) =>
          Number(second.allDay) - Number(first.allDay) ||
          first.displayStart.localeCompare(second.displayStart),
      );
      map.set(date, dayEvents);
    }

    return map;
  });

  readonly globalSearchResults = computed<GlobalSearchResult[]>(() => {
    const query = this.searchQuery().trim().toLocaleLowerCase('en-GB');
    if (!query) return [];

    const todayKey = localDateKey(new Date());
    const catMap = this.categoryMap();
    const results: GlobalSearchResult[] = [];

    for (const event of this.events()) {
      const categoryName = (catMap.get(event.categoryId)?.name ?? '').toLocaleLowerCase('en-GB');
      const matches =
        event.title.toLocaleLowerCase('en-GB').includes(query) ||
        event.notes.toLocaleLowerCase('en-GB').includes(query) ||
        categoryName.includes(query);
      if (!matches) continue;

      const timeLabel =
        event.endDate && event.endDate > event.date
          ? `${event.date} → ${event.endDate}`
          : event.allDay
            ? 'All day'
            : event.start;

      results.push({
        key: `ev-${event.id}`,
        title: event.title,
        date: event.date,
        endDate: event.endDate ?? null,
        categoryId: event.categoryId,
        timeLabel,
        isHoliday: false,
        notes: event.notes,
        event,
      });
    }

    const baseYear = new Date().getFullYear();
    const holidayOpts = this.holidayOptions();
    const holidayYears = new Set([baseYear, baseYear + 1, this.vacationYear()]);
    for (const yr of holidayYears) {
      for (const [date, name] of Object.entries(holidaysForYear(yr, holidayOpts))) {
        if (!name.toLocaleLowerCase('en-GB').includes(query)) continue;
        results.push({
          key: `hol-${date}`,
          title: name,
          date,
          endDate: null,
          categoryId: 'holiday',
          timeLabel: 'Portugal holiday',
          isHoliday: true,
          notes: '',
          event: null,
        });
      }
    }

    results.sort((a, b) => {
      const aUpcoming = a.date >= todayKey ? 0 : 1;
      const bUpcoming = b.date >= todayKey ? 0 : 1;
      if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;
      return aUpcoming === 0 ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date);
    });

    return results.slice(0, 24);
  });

  readonly visibleSearchMatchCount = computed(() => {
    if (!this.searchQuery().trim()) return 0;
    return this.globalSearchResults().length;
  });

  readonly selectedEvents = computed(
    () => this.visibleEventsByDate().get(this.selectedDate()) ?? [],
  );

  readonly agendaDates = computed(() => {
    const byDate = this.visibleEventsByDate();
    return this.monthCells().filter(
      (cell) => !cell.outside && (byDate.get(cell.date)?.length ?? 0) > 0,
    );
  });

  readonly currentYearAllowance = computed<YearAllowance>(() => {
    const key = String(this.vacationYear());
    return this.allowancesByYear()[key] ?? { ...DEFAULT_ALLOWANCE };
  });

  readonly vacationAllowance = computed(() => this.currentYearAllowance().vacation);
  readonly closureAllowance = computed(() => this.currentYearAllowance().closure);

  readonly yearHolidays = computed(() =>
    holidaysForYear(this.vacationYear(), this.holidayOptions()),
  );

  readonly holidayList = computed(() =>
    Object.entries(this.yearHolidays()).sort(([a], [b]) => a.localeCompare(b)),
  );

  readonly holidayCount = computed(() => this.holidayList().length);

  readonly plannedEntries = computed(() =>
    Object.values(this.plan())
      .filter((entry) => entry.date.startsWith(`${this.vacationYear()}-`))
      .sort((a, b) => a.date.localeCompare(b.date)),
  );

  readonly plannedBlocks = computed(() =>
    groupPlannedBlocks(this.vacationYear(), this.plan(), this.holidayOptions()),
  );

  readonly vacationUsed = computed(
    () => this.plannedEntries().filter((entry) => entry.type === 'vacation').length,
  );

  readonly unapprovedVacationCount = computed(
    () =>
      this.plannedEntries().filter((entry) => entry.type === 'vacation' && !entry.approved).length,
  );

  readonly closureUsed = computed(
    () => this.plannedEntries().filter((entry) => entry.type === 'closure').length,
  );

  readonly vacationRemaining = computed(() => this.vacationAllowance() - this.vacationUsed());
  readonly closureRemaining = computed(() => this.closureAllowance() - this.closureUsed());

  readonly vacationProgress = computed(() =>
    this.vacationAllowance()
      ? Math.min(100, (this.vacationUsed() / this.vacationAllowance()) * 100)
      : this.vacationUsed() > 0
        ? 100
        : 0,
  );

  readonly closureProgress = computed(() =>
    this.closureAllowance()
      ? Math.min(100, (this.closureUsed() / this.closureAllowance()) * 100)
      : this.closureUsed() > 0
        ? 100
        : 0,
  );

  readonly bridgeSuggestions = computed(() =>
    makeBridgeSuggestions(this.vacationYear(), this.plan(), this.holidayOptions()),
  );

  readonly vacationCalendarMonths = computed<VacationMonthViewModel[]>(() => {
    const year = this.vacationYear();
    const holidays = this.yearHolidays();
    const planMap = this.plan();

    return Array.from({ length: 12 }, (_, month) => {
      const monthDate = new Date(year, month, 1, 12);
      const name = capitalize(MONTH_ONLY_FORMAT.format(monthDate));
      const cells = makeMonthCells(monthDate).map((cell) => {
        if (cell.outside) {
          return {
            date: '',
            day: 0,
            outside: true,
            weekend: false,
            holidayName: null,
            canPlan: false,
            entry: null,
            ariaLabel: '',
          };
        }
        const weekend = isWeekendDate(cell.date);
        const holidayName = holidays[cell.date] ?? null;
        const entry = planMap[cell.date] ?? null;
        const parsed = parseDate(cell.date);
        const baseLabel = parsed ? LONG_DATE_FORMAT.format(parsed) : cell.date;
        const suffix = holidayName
          ? `, holiday: ${holidayName}`
          : entry
            ? `, ${entry.type === 'vacation' ? 'vacation' : 'office closure'}${entry.approved ? ' (approved)' : ''}`
            : '';
        return {
          date: cell.date,
          day: cell.day,
          outside: false,
          weekend,
          holidayName,
          canPlan: !weekend && !holidayName,
          entry,
          ariaLabel: `${baseLabel}${suffix}`,
        };
      });
      return { month, name, cells };
    });
  });

  private cloudUnsubscribe: (() => void) | null = null;
  private activeCloudUid: string | null = null;
  private isApplyingRemote = false;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly firedReminders = new Set<string>();

  private readonly onStorageEvent = (event: StorageEvent): void => {
    if (event.key === COLOR_SCHEME_KEY) {
      this.theme.set(this.readStoredColorScheme());
    }
  };

  constructor() {
    this.loadLocalData();

    effect(() => {
      this.applyDocumentColorScheme(this.theme());
    });

    effect(() => {
      const user = this.firebase.user();
      if (user && user.uid !== this.activeCloudUid) {
        void this.connectCloudUser(user.uid);
      } else if (!user && this.activeCloudUid) {
        this.disconnectCloud();
      }
    });

    let reminderTimer: ReturnType<typeof setInterval> | null = null;
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.onStorageEvent);
      if (!/jsdom/i.test(navigator.userAgent)) {
        reminderTimer = window.setInterval(() => this.checkDueReminders(), 30_000);
      }
    }

    this.destroyRef.onDestroy(() => {
      this.disconnectCloud();
      if (this.noticeTimer) clearTimeout(this.noticeTimer);
      if (reminderTimer) window.clearInterval(reminderTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', this.onStorageEvent);
      }
    });
  }

  showNotice(
    message: string,
    tone: NoticeTone = 'info',
    action: NoticeAction | null = null,
    autoDismissMs = action ? 7000 : 0,
  ): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.noticeTone.set(tone);
    this.noticeAction.set(action);
    this.notice.set(message);
    if (autoDismissMs > 0 && typeof window !== 'undefined' && !/jsdom/i.test(navigator.userAgent)) {
      this.noticeTimer = setTimeout(() => {
        this.notice.set('');
        this.noticeAction.set(null);
        this.noticeTimer = null;
      }, autoDismissMs);
    }
  }

  runNoticeAction(): void {
    const action = this.noticeAction();
    this.dismissNotice();
    action?.onAction();
  }

  dismissNotice(): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.notice.set('');
    this.noticeAction.set(null);
  }

  async requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      this.notificationPermission.set('unsupported');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      this.notificationPermission.set(result);
      return result;
    } catch {
      const current = this.readNotificationPermission();
      this.notificationPermission.set(current);
      return current;
    }
  }

  private readNotificationPermission(): NotificationPermission | 'unsupported' {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      return 'unsupported';
    }
    return Notification.permission;
  }

  private checkDueReminders(): void {
    const now = new Date();
    const todayKey = localDateKey(now);
    const tomorrowKey = dateKeyOffset(now, 1);
    const nowMs = now.getTime();

    for (const event of this.events()) {
      if (event.reminderMinutes === null || event.reminderMinutes === undefined) continue;
      for (const dateKey of [todayKey, tomorrowKey]) {
        const occurrences = eventOccurrencesForDate(event, dateKey);
        for (const occ of occurrences) {
          if (occ.spanDayIndex && occ.spanDayIndex > 0) continue;
          const base = parseDate(dateKey);
          if (!base) continue;
          const [hours, minutes] = occ.allDay
            ? [9, 0]
            : occ.displayStart.split(':').map(Number);
          const startMs = new Date(
            base.getFullYear(),
            base.getMonth(),
            base.getDate(),
            hours,
            minutes,
          ).getTime();
          const triggerMs = startMs - event.reminderMinutes * 60_000;
          const fireKey = `${event.id}::${dateKey}::${event.reminderMinutes}`;
          if (nowMs >= triggerMs && nowMs < triggerMs + 60_000 && !this.firedReminders.has(fireKey)) {
            this.firedReminders.add(fireKey);
            const timeText = occ.allDay ? 'All day' : occ.displayStart;
            const body = `${timeText}${event.notes ? ' — ' + event.notes : ''}`;
            this.showNotice(`Reminder: ${event.title} (${timeText})`, 'info');
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification(event.title, {
                  body,
                  icon: '/icons/clearday-192.png',
                  tag: fireKey,
                });
              } catch {
                // fallback already shown in notice banner
              }
            }
          }
        }
      }
    }
  }

  resolveConfirm(confirmed: boolean): void {
    const prompt = this.pendingConfirm();
    this.pendingConfirm.set(null);
    if (confirmed && prompt) {
      prompt.onConfirm();
    }
  }

  continueLocalOnly(): void {
    this.localModeEnabled.set(true);
    try {
      localStorage.setItem(LOCAL_MODE_KEY, '1');
    } catch {
      // ignore
    }
  }

  async signInWithGoogle(): Promise<void> {
    const user = await this.firebase.signInWithGoogle();
    if (user) {
      this.localModeEnabled.set(false);
      try {
        localStorage.removeItem(LOCAL_MODE_KEY);
      } catch {
        // ignore
      }
    }
  }

  async signOut(): Promise<void> {
    this.disconnectCloud();
    await this.firebase.signOut();
    this.clearUserSessionData();
  }

  private clearUserSessionData(): void {
    this.categories.set(defaultCategories());
    this.events.set([]);
    this.plan.set({});
    this.hiddenCategoryIds.set([]);
    this.allowancesByYear.set({});
    this.vacationYear.set(DEFAULT_VACATION_YEAR);
    this.includeCarnival.set(false);
    this.municipalHoliday.set(null);
    this.searchQuery.set('');
    this.lastClickedPlanDate.set(null);
    this.saveError.set(false);
    this.notice.set('');
    this.localModeEnabled.set(false);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LOCAL_MODE_KEY);
      for (const key of LEGACY_STORAGE_KEYS) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  }

  categoryById(id: string): CalendarCategory {
    return this.categoryMap().get(id) ?? DEFAULT_CATEGORIES[0];
  }

  isCategoryVisible(id: string): boolean {
    return !this.hiddenCategorySet().has(id);
  }

  eventsForDate(date: string): CalendarEventOccurrence[] {
    return this.visibleEventsByDate().get(date) ?? [];
  }

  setTheme(mode: ThemeMode): void {
    this.theme.set(mode);
    try {
      if (mode === 'system') {
        localStorage.removeItem(COLOR_SCHEME_KEY);
      } else {
        localStorage.setItem(COLOR_SCHEME_KEY, mode);
      }
    } catch {
      // ignore
    }
    this.persistSettings();
  }

  setIncludeCarnival(include: boolean): void {
    this.includeCarnival.set(include);
    this.persistSettings();
  }

  setMunicipalHoliday(holiday: MunicipalHoliday | null): void {
    this.municipalHoliday.set(holiday);
    this.persistSettings();
  }

  switchTab(tab: 'calendar' | 'vacations'): void {
    this.activeTab.set(tab);
  }

  setCalendarView(view: 'month' | 'week' | 'agenda'): void {
    this.calendarView.set(view);
  }

  setSearchQuery(query: string): void {
    this.searchQuery.set(query);
  }

  previousPeriod(): void {
    if (this.calendarView() === 'week') {
      this.shiftSelectedDate(-7);
      return;
    }
    const month = this.visibleMonth();
    this.visibleMonth.set(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12));
  }

  nextPeriod(): void {
    if (this.calendarView() === 'week') {
      this.shiftSelectedDate(7);
      return;
    }
    const month = this.visibleMonth();
    this.visibleMonth.set(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12));
  }

  goToToday(): void {
    const today = localDateKey(new Date());
    this.selectedDate.set(today);
    this.visibleMonth.set(monthStart(today));
  }

  selectDate(date: string): void {
    this.selectedDate.set(date);
    this.visibleMonth.set(monthStart(date));
  }

  private shiftSelectedDate(days: number): void {
    const date = parseDate(this.selectedDate());
    if (!date) return;
    const nextDate = dateKeyOffset(date, days);
    this.selectedDate.set(nextDate);
    this.visibleMonth.set(monthStart(nextDate));
  }

  toggleCategoryVisibility(id: string, visible: boolean): void {
    const hidden = this.hiddenCategoryIds();
    this.hiddenCategoryIds.set(
      visible ? hidden.filter((hiddenId) => hiddenId !== id) : [...new Set([...hidden, id])],
    );
    this.persistSettings();
  }

  updateCategoryName(id: string, name: string): void {
    const cleanName = name.trim().slice(0, 30);
    if (!cleanName) return;
    this.categories.update((categories) =>
      categories.map((category) => (category.id === id ? { ...category, name: cleanName } : category)),
    );
    this.persistSettings();
  }

  updateCategoryColor(id: string, color: string): void {
    if (!/^#[\da-f]{6}$/i.test(color)) return;
    this.categories.update((categories) =>
      categories.map((category) => (category.id === id ? { ...category, color } : category)),
    );
    this.persistSettings();
  }

  addCategory(name: string, color: string): string | null {
    const cleanName = name.trim().slice(0, 30);
    if (!cleanName) return 'Enter a category name.';
    if (
      this.categories().some(
        (category) =>
          category.name.toLocaleLowerCase('en-GB') === cleanName.toLocaleLowerCase('en-GB'),
      )
    ) {
      return 'A category with this name already exists.';
    }
    if (!/^#[\da-f]{6}$/i.test(color)) return 'Choose a valid hex color.';
    this.categories.update((categories) => [
      ...categories,
      { id: `custom-${crypto.randomUUID()}`, name: cleanName, color, locked: false },
    ]);
    this.persistSettings();
    return null;
  }

  deleteCategory(id: string): string | null {
    const category = this.categories().find((item) => item.id === id);
    if (!category || category.locked) return null;
    if (this.events().some((event) => event.categoryId === id)) {
      return 'Move or delete events in this calendar before removing it.';
    }
    this.categories.update((categories) => categories.filter((item) => item.id !== id));
    this.hiddenCategoryIds.update((ids) => ids.filter((hiddenId) => hiddenId !== id));
    this.persistSettings();
    return null;
  }

  reorderCategories(sourceId: string, targetId: string): void {
    if (!sourceId || sourceId === targetId) return;
    const list = [...this.categories()];
    const from = list.findIndex((c) => c.id === sourceId);
    const to = list.findIndex((c) => c.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    this.categories.set(list);
    this.persistSettings();
  }

  saveEvent(event: CalendarEvent): void {
    const now = new Date().toISOString();
    const existing = this.events().find((item) => item.id === event.id);
    const saved: CalendarEvent = {
      ...event,
      createdAt: existing?.createdAt ?? event.createdAt ?? now,
      updatedAt: now,
    };

    // If the user creates/moves an event into a hidden category, auto-reveal it so it does not vanish.
    const wasHidden = this.hiddenCategoryIds().includes(saved.categoryId);
    if (wasHidden) {
      this.hiddenCategoryIds.update((ids) => ids.filter((id) => id !== saved.categoryId));
    }

    this.events.update((items) =>
      existing ? items.map((item) => (item.id === existing.id ? saved : item)) : [...items, saved],
    );
    this.selectedDate.set(saved.date);
    this.visibleMonth.set(monthStart(saved.date));
    this.persistLocal();

    if (wasHidden) {
      this.syncCloudBatch({
        settings: this.buildSettingsPayload(),
        upsertEvents: [saved],
      });
      this.showNotice(
        `Saved. "${this.categoryById(saved.categoryId).name}" was turned back on so you can see it.`,
        'info',
      );
    } else {
      this.syncSingleEvent(saved);
    }
  }

  deleteEvent(id: string): void {
    const existing = this.events().find((item) => item.id === id);
    if (!existing) return;
    this.events.update((items) => items.filter((item) => item.id !== id));
    this.persistLocal();
    if (this.activeCloudUid) {
      void this.firebase.deleteEvent(this.activeCloudUid, id).catch((err) => {
        console.error('Failed to delete event in Firestore', err);
        this.handleSaveError();
      });
    }
    this.showNotice(`Deleted "${existing.title}".`, 'info', {
      label: 'Undo',
      onAction: () => this.saveEvent(existing),
    });
  }

  saveEventWithScope(
    draft: CalendarEvent,
    scope: RecurrenceScope,
    occurrenceDate: string,
  ): void {
    const original = this.events().find((item) => item.id === draft.id);
    if (!original || original.repeat === 'none' || scope === 'all') {
      this.saveEvent(draft);
      return;
    }

    const now = new Date().toISOString();
    const wasHidden = this.hiddenCategoryIds().includes(draft.categoryId);
    if (wasHidden) {
      this.hiddenCategoryIds.update((ids) => ids.filter((id) => id !== draft.categoryId));
    }

    if (scope === 'single') {
      const nextExdates = [...new Set([...(original.exdates ?? []), occurrenceDate])]
        .sort()
        .slice(0, 200);
      const updatedOriginal: CalendarEvent = {
        ...original,
        exdates: nextExdates,
        updatedAt: now,
      };
      const detached: CalendarEvent = {
        ...draft,
        id: crypto.randomUUID(),
        repeat: 'none',
        repeatUntil: null,
        exdates: [],
        createdAt: now,
        updatedAt: now,
      };

      this.events.update((items) => [
        ...items.map((item) => (item.id === original.id ? updatedOriginal : item)),
        detached,
      ]);
      this.selectedDate.set(detached.date);
      this.visibleMonth.set(monthStart(detached.date));
      this.persistLocal();
      this.syncCloudBatch({
        ...(wasHidden ? { settings: this.buildSettingsPayload() } : {}),
        upsertEvents: [updatedOriginal, detached],
      });
      this.showNotice(`Updated only this occurrence of "${detached.title}".`, 'success');
      return;
    }

    // scope === 'following'
    const occParsed = parseDate(occurrenceDate);
    if (!occParsed || occurrenceDate <= original.date) {
      this.saveEvent(draft);
      return;
    }
    const prevDate = dateKeyOffset(occParsed, -1);
    const truncatedOriginal: CalendarEvent = {
      ...original,
      repeatUntil: prevDate,
      updatedAt: now,
    };
    const nextSeries: CalendarEvent = {
      ...draft,
      id: crypto.randomUUID(),
      exdates: [],
      createdAt: now,
      updatedAt: now,
    };

    this.events.update((items) => [
      ...items.map((item) => (item.id === original.id ? truncatedOriginal : item)),
      nextSeries,
    ]);
    this.selectedDate.set(nextSeries.date);
    this.visibleMonth.set(monthStart(nextSeries.date));
    this.persistLocal();
    this.syncCloudBatch({
      ...(wasHidden ? { settings: this.buildSettingsPayload() } : {}),
      upsertEvents: [truncatedOriginal, nextSeries],
    });
    this.showNotice(`Updated this and following occurrences of "${nextSeries.title}".`, 'success');
  }

  deleteEventWithScope(id: string, scope: RecurrenceScope, occurrenceDate: string): void {
    const original = this.events().find((item) => item.id === id);
    if (!original) return;
    if (original.repeat === 'none' || scope === 'all') {
      this.deleteEvent(id);
      return;
    }

    const now = new Date().toISOString();
    if (scope === 'single') {
      const updated: CalendarEvent = {
        ...original,
        exdates: [...new Set([...(original.exdates ?? []), occurrenceDate])]
          .sort()
          .slice(0, 200),
        updatedAt: now,
      };
      this.events.update((items) => items.map((item) => (item.id === id ? updated : item)));
      this.persistLocal();
      this.syncSingleEvent(updated);
      this.showNotice(`Removed occurrence of "${original.title}".`, 'info', {
        label: 'Undo',
        onAction: () => this.saveEvent(original),
      });
      return;
    }

    // scope === 'following'
    const occParsed = parseDate(occurrenceDate);
    if (!occParsed || occurrenceDate <= original.date) {
      this.deleteEvent(id);
      return;
    }
    const prevDate = dateKeyOffset(occParsed, -1);
    const updated: CalendarEvent = {
      ...original,
      repeatUntil: prevDate,
      updatedAt: now,
    };
    this.events.update((items) => items.map((item) => (item.id === id ? updated : item)));
    this.persistLocal();
    this.syncSingleEvent(updated);
    this.showNotice(`Removed "${original.title}" from ${occurrenceDate} onward.`, 'info', {
      label: 'Undo',
      onAction: () => this.saveEvent(original),
    });
  }

  moveEventOccurrence(
    occurrence: CalendarEventOccurrence,
    targetDate: string,
    targetStart: string,
  ): void {
    if (occurrence.isHoliday || occurrence.sourcePlanDate || occurrence.allDay) return;
    const original = this.events().find((item) => item.id === occurrence.id);
    if (!original) return;
    if (occurrence.occurrenceDate === targetDate && occurrence.displayStart === targetStart) {
      return;
    }

    const now = new Date().toISOString();
    if (original.repeat === 'none') {
      const moved: CalendarEvent = {
        ...original,
        date: targetDate,
        start: targetStart,
        updatedAt: now,
      };
      this.events.update((items) =>
        items.map((item) => (item.id === original.id ? moved : item)),
      );
      this.selectedDate.set(targetDate);
      this.visibleMonth.set(monthStart(targetDate));
      this.persistLocal();
      this.syncSingleEvent(moved);
      this.showNotice(`Moved "${moved.title}" to ${targetStart}.`, 'info', {
        label: 'Undo',
        onAction: () => this.saveEvent(original),
      });
      return;
    }

    // Recurring event: detach only the dragged occurrence
    const updatedSeries: CalendarEvent = {
      ...original,
      exdates: [...new Set([...(original.exdates ?? []), occurrence.occurrenceDate])]
        .sort()
        .slice(0, 200),
      updatedAt: now,
    };
    const detached: CalendarEvent = {
      ...original,
      id: crypto.randomUUID(),
      date: targetDate,
      endDate: null,
      start: targetStart,
      repeat: 'none',
      repeatUntil: null,
      exdates: [],
      createdAt: now,
      updatedAt: now,
    };

    this.events.update((items) => [
      ...items.map((item) => (item.id === original.id ? updatedSeries : item)),
      detached,
    ]);
    this.selectedDate.set(targetDate);
    this.visibleMonth.set(monthStart(targetDate));
    this.persistLocal();
    this.syncCloudBatch({ upsertEvents: [updatedSeries, detached] });
    this.showNotice(`Moved this occurrence of "${detached.title}" to ${targetStart}.`, 'info', {
      label: 'Undo',
      onAction: () => {
        this.events.update((items) =>
          items
            .filter((item) => item.id !== detached.id)
            .map((item) => (item.id === original.id ? original : item)),
        );
        this.persistLocal();
        this.syncCloudBatch({
          upsertEvents: [original],
          deleteEventIds: [detached.id],
        });
      },
    });
  }

  requestImportIcs(importedEvents: CalendarEvent[]): void {
    const count = importedEvents.length;
    this.pendingConfirm.set({
      title: `Import ${count} ${count === 1 ? 'event' : 'events'}?`,
      message: `ClearDay will add ${count} ${count === 1 ? 'event' : 'events'} from this .ics file alongside your existing schedule without overwriting current events.`,
      confirmLabel: `Import ${count}`,
      onConfirm: () => this.importIcsEvents(importedEvents),
    });
  }

  importIcsEvents(importedEvents: CalendarEvent[]): void {
    const clean = normalizeEvents(importedEvents);
    if (clean.length === 0) return;

    this.events.update((items) => [...items, ...clean]);
    this.persistLocal();
    this.syncCloudBatch({ upsertEvents: clean });
    this.showNotice(
      `Imported ${clean.length} ${clean.length === 1 ? 'event' : 'events'} from .ics.`,
      'success',
    );
  }

  setVacationYear(rawYear: string | number): void {
    const year = Number(rawYear);
    if (!this.vacationYears.includes(year)) return;
    this.vacationYear.set(year);
    this.lastClickedPlanDate.set(null);
    this.dismissNotice();
    this.persistSettings();
  }

  setAllowance(type: PlanType, rawValue: string): void {
    const max = type === 'vacation' ? 60 : 30;
    const allowance = normalizeAllowance(rawValue, 0, max);
    const yearKey = String(this.vacationYear());
    const current = this.allowancesByYear()[yearKey] ?? { ...DEFAULT_ALLOWANCE };
    const updated: YearAllowance = { ...current, [type]: allowance };
    this.allowancesByYear.update((map) => ({ ...map, [yearKey]: updated }));
    this.dismissNotice();
    this.persistSettings();
  }

  choosePlanMode(mode: PlanType): void {
    this.planMode.set(mode);
  }

  canPlanDate(date: string): boolean {
    const parsed = parseDate(date);
    if (!parsed) return false;
    return (
      !isWeekendDate(date) &&
      !holidaysForYear(parsed.getFullYear(), this.holidayOptions())[date]
    );
  }

  togglePlannedDate(date: string, shiftRange = false): void {
    if (!this.canPlanDate(date)) return;
    const anchor = this.lastClickedPlanDate();

    if (shiftRange && anchor && anchor !== date && anchor.startsWith(`${this.vacationYear()}-`)) {
      const range = dateRangeKeys(anchor, date).filter((d) => this.canPlanDate(d));
      this.planMultipleDates(range, this.planMode());
      this.lastClickedPlanDate.set(date);
      return;
    }

    this.lastClickedPlanDate.set(date);
    const mode = this.planMode();
    const entries = this.plan();
    const existing = entries[date];

    if (existing?.type === mode) {
      this.removePlannedDates([date]);
      return;
    }

    if (existing && existing.type === 'vacation' && existing.approved && mode === 'closure') {
      const label = SHORT_DATE_FORMAT.format(parseDate(date)!);
      this.pendingConfirm.set({
        title: `Replace approved vacation on ${label}?`,
        message:
          'Switching this day to office closure will remove its approved vacation status and update the synced calendar event.',
        confirmLabel: 'Switch to office closure',
        onConfirm: () => this.commitPlannedDay(date, mode),
      });
      return;
    }

    this.commitPlannedDay(date, mode);
  }

  private commitPlannedDay(date: string, mode: PlanType): void {
    const entries = this.plan();
    const existing = entries[date];
    const used = Object.values(entries).filter(
      (entry) => entry.date.startsWith(`${this.vacationYear()}-`) && entry.type === mode,
    ).length;
    const allowance = mode === 'vacation' ? this.vacationAllowance() : this.closureAllowance();
    if (used >= allowance) {
      this.showNotice(
        `All ${allowance} ${mode === 'vacation' ? 'vacation' : 'office closure'} days for ${this.vacationYear()} are used. Increase your allowance or remove another day.`,
        'warning',
      );
      return;
    }

    const newDay: PlannedDay = {
      date,
      year: Number(date.slice(0, 4)),
      type: mode,
      approved: false,
      note: existing?.note ?? '',
      updatedAt: new Date().toISOString(),
    };

    this.plan.set({ ...entries, [date]: newDay });
    const syncedOps = this.syncPlanToCalendarEvents();
    this.dismissNotice();
    this.persistLocal();
    this.syncCloudBatch({
      upsertPlannedDays: [newDay],
      ...syncedOps,
    });
  }

  applyBridgeSuggestion(dates: string[]): void {
    this.planMode.set('vacation');
    const pending = dates.filter((d) => this.canPlanDate(d) && !this.plan()[d]);
    if (pending.length === 0) return;

    const remaining = this.vacationRemaining();
    if (pending.length > remaining) {
      this.showNotice(
        `This long-weekend idea requires ${pending.length} vacation ${pending.length === 1 ? 'day' : 'days'}, but you only have ${Math.max(0, remaining)} remaining in ${this.vacationYear()}.`,
        'warning',
      );
      return;
    }

    this.planMultipleDates(pending, 'vacation');
  }

  toggleApproval(date: string): void {
    const entry = this.plan()[date];
    if (!entry || entry.type !== 'vacation') return;
    const updated: PlannedDay = {
      ...entry,
      approved: !entry.approved,
      updatedAt: new Date().toISOString(),
    };
    this.plan.set({ ...this.plan(), [date]: updated });
    const syncedOps = this.syncPlanToCalendarEvents();
    this.persistLocal();
    this.syncCloudBatch({
      upsertPlannedDays: [updated],
      ...syncedOps,
    });
  }

  approveDates(dates: string[]): void {
    const now = new Date().toISOString();
    const updatedDays: PlannedDay[] = [];
    const nextPlan = { ...this.plan() };

    for (const date of dates) {
      const entry = nextPlan[date];
      if (entry && entry.type === 'vacation' && !entry.approved) {
        const updated: PlannedDay = { ...entry, approved: true, updatedAt: now };
        nextPlan[date] = updated;
        updatedDays.push(updated);
      }
    }
    if (updatedDays.length === 0) return;

    this.plan.set(nextPlan);
    const syncedOps = this.syncPlanToCalendarEvents();
    this.persistLocal();
    this.syncCloudBatch({
      upsertPlannedDays: updatedDays,
      ...syncedOps,
    });
  }

  approveAllVacations(): void {
    const yearPrefix = `${this.vacationYear()}-`;
    const dates = Object.values(this.plan())
      .filter((entry) => entry.date.startsWith(yearPrefix) && entry.type === 'vacation' && !entry.approved)
      .map((entry) => entry.date);
    this.approveDates(dates);
  }

  updatePlannedDayNote(date: string, note: string): void {
    const entry = this.plan()[date];
    if (!entry) return;
    const clean = note.trim().slice(0, 120);
    if (clean === entry.note) return;
    const updated: PlannedDay = {
      ...entry,
      note: clean,
      updatedAt: new Date().toISOString(),
    };
    this.plan.set({ ...this.plan(), [date]: updated });
    const syncedOps = this.syncPlanToCalendarEvents();
    this.persistLocal();
    this.syncCloudBatch({
      upsertPlannedDays: [updated],
      ...syncedOps,
    });
  }

  removePlannedDate(date: string): void {
    this.removePlannedDates([date]);
  }

  requestResetPlanForCurrentYear(): void {
    const year = this.vacationYear();
    this.pendingConfirm.set({
      title: `Reset ${year} plan?`,
      message: `This clears all scheduled vacation and office closure days in ${year} and restores default allowances (${DEFAULT_ALLOWANCE.vacation} vacation, ${DEFAULT_ALLOWANCE.closure} closure).`,
      confirmLabel: `Reset ${year}`,
      danger: true,
      onConfirm: () => this.executeResetPlanForYear(year),
    });
  }

  private executeResetPlanForYear(year: number): void {
    const prefix = `${year}-`;
    const removedDates: string[] = [];
    const remaining: Record<string, PlannedDay> = {};
    for (const [date, entry] of Object.entries(this.plan())) {
      if (date.startsWith(prefix)) {
        removedDates.push(date);
      } else {
        remaining[date] = entry;
      }
    }

    this.plan.set(remaining);
    this.allowancesByYear.update((map) => ({
      ...map,
      [String(year)]: { ...DEFAULT_ALLOWANCE },
    }));
    const syncedOps = this.syncPlanToCalendarEvents();
    this.showNotice(`Reset ${year} plan to defaults.`, 'info');
    this.persistLocal();
    this.syncCloudBatch({
      settings: this.buildSettingsPayload(),
      deletePlannedDates: removedDates,
      ...syncedOps,
    });
  }

  exportSnapshot(): StoredData {
    return {
      vacationAllowance: this.vacationAllowance(),
      closureAllowance: this.closureAllowance(),
      allowancesByYear: this.allowancesByYear(),
      vacationYear: this.vacationYear(),
      plan: this.plan(),
      events: this.events(),
      categories: this.categories(),
      hiddenCategoryIds: this.hiddenCategoryIds(),
      theme: this.theme(),
      includeCarnival: this.includeCarnival(),
      municipalHoliday: this.municipalHoliday(),
    };
  }

  requestImportBackup(raw: Partial<StoredData>): void {
    this.pendingConfirm.set({
      title: 'Import backup?',
      message:
        'This replaces your current events, custom calendars, and vacation plans on this device and in your synced account.',
      confirmLabel: 'Import backup',
      danger: true,
      onConfirm: () => this.importBackup(raw),
    });
  }

  importBackup(raw: Partial<StoredData>): void {
    const previousEventIds = this.events().map((e) => e.id);
    const previousPlanDates = Object.keys(this.plan());

    this.applyStoredData(raw);
    this.persistLocal();

    if (this.activeCloudUid) {
      const nextEventIds = new Set(this.events().map((e) => e.id));
      const nextPlanDates = new Set(Object.keys(this.plan()));
      this.syncCloudBatch({
        settings: this.buildSettingsPayload(),
        upsertEvents: this.events(),
        deleteEventIds: previousEventIds.filter((id) => !nextEventIds.has(id)),
        upsertPlannedDays: Object.values(this.plan()),
        deletePlannedDates: previousPlanDates.filter((d) => !nextPlanDates.has(d)),
      });
    }
    this.showNotice('Backup imported.', 'success');
  }

  private planMultipleDates(dates: string[], mode: PlanType): void {
    const entries = this.plan();
    const toAdd = dates.filter((d) => entries[d]?.type !== mode);
    if (toAdd.length === 0) return;

    const used = Object.values(entries).filter(
      (entry) => entry.date.startsWith(`${this.vacationYear()}-`) && entry.type === mode,
    ).length;
    const allowance = mode === 'vacation' ? this.vacationAllowance() : this.closureAllowance();
    if (used + toAdd.length > allowance) {
      this.showNotice(
        `Selecting ${toAdd.length} days exceeds your ${allowance}-day ${mode === 'vacation' ? 'vacation' : 'office closure'} allowance for ${this.vacationYear()}.`,
        'warning',
      );
      return;
    }

    const now = new Date().toISOString();
    const nextPlan = { ...entries };
    const upserts: PlannedDay[] = [];
    for (const date of toAdd) {
      const day: PlannedDay = {
        date,
        year: Number(date.slice(0, 4)),
        type: mode,
        approved: false,
        note: entries[date]?.note ?? '',
        updatedAt: now,
      };
      nextPlan[date] = day;
      upserts.push(day);
    }

    this.plan.set(nextPlan);
    const syncedOps = this.syncPlanToCalendarEvents();
    this.dismissNotice();
    this.persistLocal();
    this.syncCloudBatch({
      upsertPlannedDays: upserts,
      ...syncedOps,
    });
  }

  private removePlannedDates(dates: string[]): void {
    const currentPlan = this.plan();
    const nextPlan = { ...currentPlan };
    const removedEntries: PlannedDay[] = [];
    for (const date of dates) {
      if (nextPlan[date]) {
        removedEntries.push(nextPlan[date]);
        delete nextPlan[date];
      }
    }
    if (removedEntries.length === 0) return;

    const removed = removedEntries.map((e) => e.date);
    this.plan.set(nextPlan);
    const syncedOps = this.syncPlanToCalendarEvents();
    this.persistLocal();
    this.syncCloudBatch({
      deletePlannedDates: removed,
      ...syncedOps,
    });

    const label =
      removedEntries.length === 1
        ? `Removed ${SHORT_DATE_FORMAT.format(parseDate(removedEntries[0].date)!)} from your plan.`
        : `Removed ${removedEntries.length} days from your plan.`;
    this.showNotice(label, 'info', {
      label: 'Undo',
      onAction: () => {
        const restoredPlan = { ...this.plan() };
        for (const entry of removedEntries) {
          restoredPlan[entry.date] = entry;
        }
        this.plan.set(restoredPlan);
        const restoredOps = this.syncPlanToCalendarEvents();
        this.persistLocal();
        this.syncCloudBatch({
          upsertPlannedDays: removedEntries,
          ...restoredOps,
        });
      },
    });
  }

  private syncPlanToCalendarEvents(): {
    upsertEvents: CalendarEvent[];
    deleteEventIds: string[];
  } {
    const now = new Date().toISOString();
    const activeSyncedDays = new Map<string, PlannedDay>();
    for (const [date, entry] of Object.entries(this.plan())) {
      if ((entry.type === 'vacation' && entry.approved) || entry.type === 'closure') {
        activeSyncedDays.set(date, entry);
      }
    }

    const deleteEventIds: string[] = [];
    const upsertEvents: CalendarEvent[] = [];
    const nextEvents: CalendarEvent[] = [];

    for (const event of this.events()) {
      if (!event.sourcePlanDate) {
        nextEvents.push(event);
        continue;
      }
      const planEntry = activeSyncedDays.get(event.sourcePlanDate);
      if (!planEntry) {
        deleteEventIds.push(event.id);
        continue;
      }
      const desiredCategoryId = planEntry.type === 'vacation' ? 'vacation' : 'closure';
      const rawLabel =
        planEntry.note ||
        (planEntry.type === 'vacation' ? 'Vacation' : 'Office closure');
      const desiredTitle = rawLabel.slice(0, 80);
      const desiredNotes = planEntry.note.length > 80 ? planEntry.note : '';
      const changed =
        event.categoryId !== desiredCategoryId ||
        event.title !== desiredTitle ||
        event.notes !== desiredNotes ||
        event.date !== planEntry.date ||
        !event.allDay;

      const updated: CalendarEvent = changed
        ? {
            ...event,
            date: planEntry.date,
            categoryId: desiredCategoryId,
            title: desiredTitle,
            notes: desiredNotes,
            allDay: true,
            start: '',
            duration: 0,
            updatedAt: now,
          }
        : event;

      nextEvents.push(updated);
      if (changed) upsertEvents.push(updated);
      activeSyncedDays.delete(planEntry.date);
    }

    for (const [date, planEntry] of activeSyncedDays.entries()) {
      const rawLabel =
        planEntry.note ||
        (planEntry.type === 'vacation' ? 'Vacation' : 'Office closure');
      const created: CalendarEvent = {
        id:
          planEntry.type === 'vacation'
            ? `approved-vacation-${date}`
            : `office-closure-${date}`,
        title: rawLabel.slice(0, 80),
        date,
        categoryId: planEntry.type === 'vacation' ? 'vacation' : 'closure',
        allDay: true,
        start: '',
        duration: 0,
        notes: planEntry.note.length > 80 ? planEntry.note : '',
        repeat: 'none',
        repeatUntil: null,
        sourcePlanDate: date,
        createdAt: now,
        updatedAt: now,
      };
      nextEvents.push(created);
      upsertEvents.push(created);
    }

    this.events.set(nextEvents);
    return { upsertEvents, deleteEventIds };
  }

  private async connectCloudUser(uid: string): Promise<void> {
    this.disconnectCloud();
    this.activeCloudUid = uid;

    try {
      const hasCloud = await this.firebase.hasExistingCloudData(uid);
      if (this.activeCloudUid !== uid) return;
      if (!hasCloud && this.hasLocalUserContent()) {
        await this.firebase.applyBatch(uid, {
          settings: this.buildSettingsPayload(),
          upsertEvents: this.events(),
          upsertPlannedDays: Object.values(this.plan()),
        });
        if (this.activeCloudUid !== uid) return;
        this.showNotice('Local calendar synced to your Google account.', 'success');
      }
    } catch (error) {
      if (this.activeCloudUid !== uid) return;
      console.error('Could not check/migrate cloud data.', error);
      this.handleSaveError();
    }

    if (this.activeCloudUid !== uid) return;
    this.cloudUnsubscribe = this.firebase.subscribeUserData(uid, {
      onSettings: (remoteSettings) => {
        if (!remoteSettings) return;
        this.isApplyingRemote = true;
        try {
          if (remoteSettings.vacationYear !== undefined) {
            const yr = Number(remoteSettings.vacationYear);
            if (this.vacationYears.includes(yr)) this.vacationYear.set(yr);
          }
          if (remoteSettings.allowancesByYear) {
            this.allowancesByYear.set(
              normalizeAllowancesByYear(remoteSettings.allowancesByYear),
            );
          }
          if (remoteSettings.categories) {
            this.categories.set(normalizeCategories(remoteSettings.categories));
          }
          if (Array.isArray(remoteSettings.hiddenCategoryIds)) {
            this.hiddenCategoryIds.set(
              [
                ...new Set(
                  remoteSettings.hiddenCategoryIds
                    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                    .map((id) => id.trim().slice(0, 64)),
                ),
              ].slice(0, 30),
            );
          }
          if (remoteSettings.theme) {
            const normalized = normalizeTheme(remoteSettings.theme);
            this.theme.set(normalized);
            try {
              if (normalized === 'system') localStorage.removeItem(COLOR_SCHEME_KEY);
              else localStorage.setItem(COLOR_SCHEME_KEY, normalized);
            } catch {
              // ignore
            }
          }
          if (typeof remoteSettings.includeCarnival === 'boolean') {
            this.includeCarnival.set(remoteSettings.includeCarnival);
          }
          if (remoteSettings.municipalHoliday !== undefined) {
            this.municipalHoliday.set(normalizeMunicipalHoliday(remoteSettings.municipalHoliday));
          }
          this.persistLocal();
        } finally {
          this.isApplyingRemote = false;
        }
      },
      onEvents: (remoteEvents) => {
        this.isApplyingRemote = true;
        try {
          this.events.set(normalizeEvents(remoteEvents));
          this.persistLocal();
        } finally {
          this.isApplyingRemote = false;
        }
      },
      onPlannedDays: (remoteDays) => {
        this.isApplyingRemote = true;
        try {
          const record: Record<string, PlannedDay> = {};
          for (const day of remoteDays) {
            record[day.date] = day;
          }
          this.plan.set(normalizePlan(record, this.holidayOptions()));
          this.persistLocal();
        } finally {
          this.isApplyingRemote = false;
        }
      },
      onError: (error) => {
        console.error('Firestore real-time subscription error.', error);
        this.handleSaveError();
      },
    });
  }

  private disconnectCloud(): void {
    this.cloudUnsubscribe?.();
    this.cloudUnsubscribe = null;
    this.activeCloudUid = null;
  }

  private hasLocalUserContent(): boolean {
    return this.events().length > 0 || Object.keys(this.plan()).length > 0;
  }

  private buildSettingsPayload(): AppSettings {
    return {
      vacationYear: this.vacationYear(),
      allowancesByYear: this.allowancesByYear(),
      categories: this.categories(),
      hiddenCategoryIds: this.hiddenCategoryIds(),
      theme: this.theme(),
      includeCarnival: this.includeCarnival(),
      municipalHoliday: this.municipalHoliday(),
      updatedAt: new Date().toISOString(),
    };
  }

  private persistSettings(): void {
    this.persistLocal();
    if (this.activeCloudUid && !this.isApplyingRemote) {
      void this.firebase
        .saveSettings(this.activeCloudUid, this.buildSettingsPayload())
        .then(() => this.saveError.set(false))
        .catch((err) => {
          console.error('Failed to save settings to Firestore', err);
          this.handleSaveError();
        });
    }
  }

  private syncSingleEvent(event: CalendarEvent): void {
    if (this.activeCloudUid && !this.isApplyingRemote) {
      void this.firebase
        .saveEvent(this.activeCloudUid, event)
        .then(() => this.saveError.set(false))
        .catch((err) => {
          console.error('Failed to save event to Firestore', err);
          this.handleSaveError();
        });
    }
  }

  private syncCloudBatch(ops: BatchSyncOperations): void {
    if (this.activeCloudUid && !this.isApplyingRemote) {
      void this.firebase
        .applyBatch(this.activeCloudUid, ops)
        .then(() => this.saveError.set(false))
        .catch((err) => {
          console.error('Failed to batch sync to Firestore', err);
          this.handleSaveError();
        });
    }
  }

  private handleSaveError(): void {
    this.saveError.set(true);
    this.showNotice(
      'Sync failed. Your changes remain saved on this device.',
      'error',
    );
  }

  private loadLocalData(): void {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        this.applyStoredData(JSON.parse(saved) as Partial<StoredData>);
        return;
      }
      for (const key of LEGACY_STORAGE_KEYS) {
        const legacy = localStorage.getItem(key);
        if (legacy) {
          this.applyStoredData(JSON.parse(legacy) as Partial<StoredData>);
          this.persistLocal();
          return;
        }
      }
    } catch (error) {
      console.error('Could not read the saved calendar.', error);
      this.showNotice('Saved calendar data was unreadable. Started fresh.', 'error');
    }
  }

  private applyStoredData(saved: Partial<StoredData>): void {
    const savedYear = Number(saved.vacationYear);
    const activeYear = this.vacationYears.includes(savedYear) ? savedYear : DEFAULT_VACATION_YEAR;
    this.vacationYear.set(activeYear);
    this.allowancesByYear.set(
      normalizeAllowancesByYear(
        saved.allowancesByYear,
        saved.vacationAllowance,
        saved.closureAllowance,
        activeYear,
      ),
    );
    if (saved.theme) {
      this.theme.set(normalizeTheme(saved.theme));
    }
    this.includeCarnival.set(saved.includeCarnival === true);
    this.municipalHoliday.set(normalizeMunicipalHoliday(saved.municipalHoliday));
    this.categories.set(normalizeCategories(saved.categories));
    this.hiddenCategoryIds.set(
      Array.isArray(saved.hiddenCategoryIds)
        ? [
            ...new Set(
              saved.hiddenCategoryIds
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim().slice(0, 64)),
            ),
          ].slice(0, 30)
        : [],
    );
    this.plan.set(normalizePlan(saved.plan, this.holidayOptions()));
    this.events.set(normalizeEvents(saved.events));
    this.syncPlanToCalendarEvents();
  }

  private persistLocal(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.exportSnapshot()));
      if (!this.activeCloudUid) {
        this.saveError.set(false);
      }
    } catch (error) {
      console.error('Could not save the calendar locally.', error);
      this.saveError.set(true);
      this.showNotice('Storage full or blocked. Could not save locally.', 'error');
    }
  }

  private readLocalModePreference(): boolean {
    try {
      return localStorage.getItem(LOCAL_MODE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private readStoredColorScheme(): ThemeMode {
    try {
      const value = localStorage.getItem(COLOR_SCHEME_KEY);
      if (value === 'light' || value === 'dark') return value;
    } catch {
      // ignore
    }
    return 'system';
  }

  private applyDocumentColorScheme(mode: ThemeMode): void {
    if (typeof document === 'undefined') return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'color-scheme';
      document.head.append(meta);
    }
    meta.content = mode === 'system' ? 'light dark' : mode;
  }
}
