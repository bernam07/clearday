import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

const VACATION_YEAR = 2027;
const STORAGE_KEY = 'plano-calendar-v2';
const LEGACY_STORAGE_KEYS = ['plano-ferias-2027'];
const MONTHS = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const LONG_DATE = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

interface CalendarCategory {
  id: string;
  name: string;
  color: string;
  locked: boolean;
}

interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  categoryId: string;
  allDay: boolean;
  start: string;
  duration: number;
  notes: string;
  repeat: RepeatRule;
  repeatUntil?: string;
  sourcePlanDate?: string;
  isHoliday?: boolean;
}

type RepeatRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

interface CalendarEventOccurrence extends CalendarEvent {
  displayStart: string;
  displayDuration: number;
  occurrenceDate: string;
}

interface BridgeSuggestion {
  holidayName: string;
  holidayDate: string;
  leaveDates: string[];
  daysOff: number;
}

interface PlannedDay {
  type: 'vacation' | 'closure';
  approved: boolean;
}

interface StoredData {
  vacationAllowance: number;
  closureAllowance: number;
  vacationYear: number;
  plan: Record<string, PlannedDay>;
  events: CalendarEvent[];
  categories: CalendarCategory[];
  hiddenCategoryIds: string[];
}

interface CalendarCell {
  date: string;
  day: number;
  outside: boolean;
}

interface EventDraft {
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

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

const DEFAULT_CATEGORIES: CalendarCategory[] = [
  { id: 'holiday', name: 'Holidays', color: '#e89a45', locked: true },
  { id: 'personal', name: 'Personal', color: '#a7d6ad', locked: false },
  { id: 'work', name: 'Work', color: '#274c77', locked: false },
  { id: 'vacation', name: 'Vacation', color: '#7d8ed6', locked: true },
  { id: 'closure', name: 'Office closure', color: '#d19a61', locked: true },
];

const DEFAULT_DATA: StoredData = {
  vacationAllowance: 22,
  closureAllowance: 5,
  vacationYear: VACATION_YEAR,
  plan: {},
  events: [],
  categories: DEFAULT_CATEGORIES.map((category) => ({ ...category })),
  hiddenCategoryIds: [],
};

const DURATION_OPTIONS = [10, 30, 60, 120, 180, 240, 300, 360, 480];

@Component({
  selector: 'app-root',
  imports: [FormsModule],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly categories = signal<CalendarCategory[]>(DEFAULT_DATA.categories);
  protected readonly events = signal<CalendarEvent[]>([]);
  protected readonly plan = signal<Record<string, PlannedDay>>({});
  protected readonly hiddenCategoryIds = signal<string[]>([]);
  protected readonly vacationAllowance = signal(DEFAULT_DATA.vacationAllowance);
  protected readonly closureAllowance = signal(DEFAULT_DATA.closureAllowance);
  protected readonly vacationYear = signal(VACATION_YEAR);
  protected readonly activeTab = signal<'calendar' | 'vacations'>('calendar');
  protected readonly calendarView = signal<'month' | 'week' | 'agenda'>('month');
  protected readonly planMode = signal<'vacation' | 'closure'>('vacation');
  protected readonly selectedDate = signal(localDateKey(new Date()));
  protected readonly visibleMonth = signal(monthStart(localDateKey(new Date())));
  protected readonly notice = signal('');
  protected readonly isEventDialogOpen = signal(false);
  protected readonly isCategoryDialogOpen = signal(false);
  protected readonly showInstallButton = signal(false);
  protected readonly eventFormError = signal('');
  protected readonly categoryFormError = signal('');
  protected readonly isAllDay = signal(false);
  protected readonly selectedDuration = signal('60');
  protected readonly draggingCategoryId = signal<string | null>(null);

  protected readonly eventDialog = viewChild<ElementRef<HTMLDialogElement>>('eventDialog');
  protected readonly categoryDialog = viewChild<ElementRef<HTMLDialogElement>>('categoryDialog');

  protected readonly eventDraft: EventDraft = this.emptyDraft();
  protected newCategoryName = '';
  protected newCategoryColor = '#81b88c';
  protected readonly monthLabel = computed(() => capitalize(MONTHS.format(this.visibleMonth())));
  protected readonly monthCells = computed(() => this.makeMonthCells(this.visibleMonth()));
  protected readonly weekCells = computed(() => {
    const start = weekStart(this.selectedDate());
    return Array.from({ length: 7 }, (_, index) => {
      const date = dateKeyOffset(start, index);
      const parsed = parseDate(date)!;
      return { date, day: parsed.getDate(), outside: false };
    });
  });
  protected readonly agendaDates = computed(() =>
    this.makeMonthCells(this.visibleMonth())
      .filter((cell) => !cell.outside && this.getEventsForDate(cell.date).length > 0),
  );
  protected readonly calendarHeading = computed(() => {
    if (this.calendarView() !== 'week') return this.monthLabel();
    const dates = this.weekCells();
    const first = parseDate(dates[0].date)!;
    const last = parseDate(dates[6].date)!;
    const sameMonth = first.getMonth() === last.getMonth();
    const dateRange = sameMonth
      ? `${first.getDate()}–${SHORT_DATE.format(last)}`
      : `${SHORT_DATE.format(first)}–${SHORT_DATE.format(last)}`;
    return `${dateRange} ${last.getFullYear()}`;
  });
  protected readonly selectedDateLabel = computed(() => {
    const date = parseDate(this.selectedDate());
    return date ? capitalize(LONG_DATE.format(date)) : '—';
  });
  protected readonly selectedEvents = computed(() => this.getEventsForDate(this.selectedDate()));
  protected readonly plannedEntries = computed(() =>
    Object.entries(this.plan())
      .filter(([date]) => date.startsWith(`${this.vacationYear()}-`))
      .sort(([first], [second]) => first.localeCompare(second)),
  );
  protected readonly vacationUsed = computed(
    () => this.plannedEntries().filter(([, entry]) => entry.type === 'vacation').length,
  );
  protected readonly closureUsed = computed(
    () => this.plannedEntries().filter(([, entry]) => entry.type === 'closure').length,
  );
  protected readonly vacationRemaining = computed(() => this.vacationAllowance() - this.vacationUsed());
  protected readonly closureRemaining = computed(() => this.closureAllowance() - this.closureUsed());
  protected readonly vacationProgress = computed(() =>
    this.vacationAllowance() ? Math.min(100, (this.vacationUsed() / this.vacationAllowance()) * 100) : 0,
  );
  protected readonly closureProgress = computed(() =>
    this.closureAllowance() ? Math.min(100, (this.closureUsed() / this.closureAllowance()) * 100) : 0,
  );
  protected readonly holidayCount = computed(() => Object.keys(holidaysForYear(this.vacationYear())).length);
  protected readonly vacationMonths = Array.from({ length: 12 }, (_, month) => month);
  protected readonly vacationYears = Array.from(
    { length: 10 },
    (_, index) => new Date().getFullYear() - 1 + index,
  );
  protected readonly repeatRules: RepeatRule[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
  protected readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  protected readonly durationOptions = DURATION_OPTIONS;
  protected readonly holidayList = computed(() =>
    Object.entries(holidaysForYear(this.vacationYear())).sort(([first], [second]) => first.localeCompare(second)),
  );
  protected readonly bridgeSuggestions = computed(() =>
    makeBridgeSuggestions(this.vacationYear(), this.plan()),
  );

  private readonly beforeInstallPrompt = (event: Event): void => {
    if (!('prompt' in event) || typeof event.prompt !== 'function') return;
    event.preventDefault();
    this.showInstallButton.set(true);
    this.installPrompt = event as InstallPromptEvent;
  };

  private installPrompt: InstallPromptEvent | null = null;
  private draggedCategory: string | null = null;

  constructor() {
    this.loadStoredData();
    window.addEventListener('beforeinstallprompt', this.beforeInstallPrompt);
  }

  protected switchTab(tab: 'calendar' | 'vacations'): void {
    this.activeTab.set(tab);
  }

  protected previousMonth(): void {
    if (this.calendarView() === 'week') {
      this.shiftSelectedDate(-7);
      return;
    }
    const month = this.visibleMonth();
    this.visibleMonth.set(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12));
  }

  protected nextMonth(): void {
    if (this.calendarView() === 'week') {
      this.shiftSelectedDate(7);
      return;
    }
    const month = this.visibleMonth();
    this.visibleMonth.set(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12));
  }

  protected setCalendarView(view: 'month' | 'week' | 'agenda'): void {
    this.calendarView.set(view);
  }

  protected goToToday(): void {
    const today = localDateKey(new Date());
    this.selectedDate.set(today);
    this.visibleMonth.set(monthStart(today));
  }

  protected selectDate(date: string): void {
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

  protected setVacationYear(rawYear: string): void {
    const year = Number(rawYear);
    if (!this.vacationYears.includes(year)) return;
    this.vacationYear.set(year);
    this.persist();
  }

  protected applyBridgeSuggestion(dates: string[]): void {
    this.planMode.set('vacation');
    for (const date of dates) {
      if (!this.plan()[date]) this.addPlannedDate(date);
    }
  }

  protected isToday(date: string): boolean {
    return date === localDateKey(new Date());
  }

  protected isSelected(date: string): boolean {
    return date === this.selectedDate();
  }

  protected isWeekend(date: string): boolean {
    const parsed = parseDate(date);
    return !!parsed && [0, 6].includes(parsed.getDay());
  }

  protected dateLabel(date: string): string {
    const parsed = parseDate(date);
    return parsed ? LONG_DATE.format(parsed) : '';
  }

  protected vacationMonthName(month: number): string {
    return capitalize(new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(new Date(this.vacationYear(), month, 1, 12)));
  }

  protected vacationMonthCells(month: number): CalendarCell[] {
    return this.makeMonthCells(new Date(this.vacationYear(), month, 1, 12));
  }

  protected holidayName(date: string): string | null {
    return holidaysForYear(this.vacationYear())[date] ?? null;
  }

  protected formatRepeat(rule: RepeatRule): string {
    return {
      none: '',
      daily: 'Repeats daily',
      weekly: 'Repeats weekly',
      monthly: 'Repeats monthly',
      yearly: 'Repeats yearly',
    }[rule];
  }

  protected conflictingEvents(): string[] {
    if (!this.eventDraft.title.trim() || !parseDate(this.eventDraft.date)) return [];
    const duration =
      this.selectedDuration() === 'custom'
        ? Number(this.eventDraft.customDuration)
        : Number(this.selectedDuration());
    if (
      !this.isAllDay() &&
      (!/^\d{2}:\d{2}$/.test(this.eventDraft.start) ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 1440)
    ) {
      return [];
    }

    const draft: CalendarEvent = {
      id: this.eventDraft.id || '__draft__',
      title: this.eventDraft.title.trim(),
      date: this.eventDraft.date,
      categoryId: this.eventDraft.categoryId,
      allDay: this.isAllDay(),
      start: this.isAllDay() ? '' : this.eventDraft.start,
      duration: this.isAllDay() ? 0 : duration,
      notes: '',
      repeat: this.eventDraft.repeat,
      ...(this.eventDraft.repeatUntil ? { repeatUntil: this.eventDraft.repeatUntil } : {}),
    };
    const end = repeatCheckEnd(draft);
    const conflicts = new Set<string>();
    for (const date of occurrenceDatesBetween(draft, draft.date, end)) {
      for (const dayOffset of [0, 1]) {
        const collisionDate = dateKeyOffset(parseDate(date)!, dayOffset);
        const candidateOccurrence = eventOccurrenceForDate(draft, collisionDate);
        const candidateRange = candidateOccurrence && eventRangeForDate(candidateOccurrence, collisionDate);
        if (!candidateRange) continue;
        for (const other of this.events()) {
          if (other.id === this.eventDraft.id) continue;
          const occurrence = eventOccurrenceForDate(other, collisionDate);
          const otherRange = occurrence && eventRangeForDate(occurrence, collisionDate);
          if (
            otherRange &&
            candidateRange.start < otherRange.end &&
            otherRange.start < candidateRange.end
          ) {
            conflicts.add(other.title);
          }
        }
      }
    }
    return [...conflicts];
  }

  protected editEventFromCell(mouseEvent: MouseEvent, event: CalendarEvent): void {
    mouseEvent.stopPropagation();
    this.editEvent(event);
  }

  protected holidaysForDate(date: string): string | null {
    if (!this.isCategoryVisible('holiday')) return null;
    return holidaysForYear(Number(date.slice(0, 4)))[date] ?? null;
  }

  protected visibleEventsForDate(date: string): CalendarEventOccurrence[] {
    return this.events()
      .filter((event) => this.isCategoryVisible(event.categoryId))
      .map((event) => eventOccurrenceForDate(event, date))
      .filter((event): event is CalendarEventOccurrence => event !== null)
      .sort(
        (first, second) =>
          Number(second.allDay) - Number(first.allDay) || first.displayStart.localeCompare(second.displayStart),
      );
  }

  protected categoryById(id: string): CalendarCategory {
    return this.categories().find((category) => category.id === id) ?? DEFAULT_CATEGORIES[0];
  }

  protected isCategoryVisible(id: string): boolean {
    return !this.hiddenCategoryIds().includes(id);
  }

  protected toggleCategoryVisibility(id: string, visible: boolean): void {
    const hidden = this.hiddenCategoryIds();
    this.hiddenCategoryIds.set(
      visible ? hidden.filter((hiddenId) => hiddenId !== id) : [...new Set([...hidden, id])],
    );
    this.persist();
  }

  protected getEventsForDate(date: string): CalendarEventOccurrence[] {
    const events = this.visibleEventsForDate(date);
    const holiday = this.holidaysForDate(date);
    if (holiday) {
      events.push({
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
      });
    }
    return events.sort(
      (first, second) =>
        Number(second.allDay) - Number(first.allDay) || first.displayStart.localeCompare(second.displayStart),
    );
  }

  protected formatShortDate(date: string): string {
    const parsed = parseDate(date);
    return parsed ? SHORT_DATE.format(parsed) : date;
  }

  protected formatEventTime(event: CalendarEventOccurrence): string {
    return event.allDay
      ? 'All day'
      : `${event.displayStart}–${formatTimeEnd(event.displayStart, event.displayDuration)}`;
  }

  protected durationLabel(duration: number): string {
    if (duration < 60) return `${duration} minutes`;
    if (duration % 60 !== 0) return `${duration} minutes`;
    const hours = duration / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }

  protected openNewEvent(date = this.selectedDate()): void {
    this.eventDraft.id = '';
    this.eventDraft.title = '';
    this.eventDraft.date = date;
    this.eventDraft.categoryId = this.categories().find((category) => !['holiday', 'vacation'].includes(category.id))?.id ?? 'personal';
    this.eventDraft.allDay = false;
    this.eventDraft.start = '09:00';
    this.eventDraft.duration = '60';
    this.eventDraft.customDuration = '';
    this.eventDraft.notes = '';
    this.eventDraft.repeat = 'none';
    this.eventDraft.repeatUntil = '';
    this.isAllDay.set(false);
    this.selectedDuration.set('60');
    this.eventFormError.set('');
    this.isEventDialogOpen.set(true);
    queueMicrotask(() => this.eventDialog()?.nativeElement.showModal());
  }

  protected editEvent(event: CalendarEvent): void {
    if (event.isHoliday || event.sourcePlanDate) return;
    const knownDuration = DURATION_OPTIONS.includes(event.duration);
    this.eventDraft.id = event.id;
    this.eventDraft.title = event.title;
    this.eventDraft.date = event.date;
    this.eventDraft.categoryId = event.categoryId;
    this.eventDraft.allDay = event.allDay;
    this.eventDraft.start = event.start || '09:00';
    this.eventDraft.duration = knownDuration ? String(event.duration) : 'custom';
    this.eventDraft.customDuration = knownDuration ? '' : String(event.duration);
    this.eventDraft.notes = event.notes;
    this.eventDraft.repeat = event.repeat;
    this.eventDraft.repeatUntil = event.repeatUntil ?? '';
    this.isAllDay.set(event.allDay);
    this.selectedDuration.set(this.eventDraft.duration);
    this.eventFormError.set('');
    this.isEventDialogOpen.set(true);
    queueMicrotask(() => this.eventDialog()?.nativeElement.showModal());
  }

  protected onDurationChange(value: string): void {
    this.selectedDuration.set(value);
    this.eventDraft.duration = value;
  }

  protected onAllDayChange(value: boolean): void {
    this.isAllDay.set(value);
    this.eventDraft.allDay = value;
  }

  protected saveEvent(): void {
    const title = this.eventDraft.title.trim();
    const date = this.eventDraft.date;
    const categoryId = this.eventDraft.categoryId;
    const duration =
      this.selectedDuration() === 'custom'
        ? Number(this.eventDraft.customDuration)
        : Number(this.selectedDuration());
    const validDate = !!parseDate(date);
    if (!title || !validDate || !this.categories().some((category) => category.id === categoryId)) {
      this.eventFormError.set('Enter a title, a valid date and a category.');
      return;
    }
    if (
      !this.isAllDay() &&
      (!/^\d{2}:\d{2}$/.test(this.eventDraft.start) ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 1440)
    ) {
      this.eventFormError.set('Enter a start time and a valid duration (1–1440 minutes).');
      return;
    }
    if (
      this.eventDraft.repeat !== 'none' &&
      this.eventDraft.repeatUntil &&
      (!parseDate(this.eventDraft.repeatUntil) || this.eventDraft.repeatUntil < date)
    ) {
      this.eventFormError.set('Choose a repeat-until date on or after the event date.');
      return;
    }

    const existing = this.events().find((event) => event.id === this.eventDraft.id);
    const saved: CalendarEvent = {
      id: this.eventDraft.id || crypto.randomUUID(),
      title,
      date,
      categoryId,
      allDay: this.isAllDay(),
      start: this.isAllDay() ? '' : this.eventDraft.start,
      duration: this.isAllDay() ? 0 : duration,
      notes: this.eventDraft.notes.trim(),
      repeat: this.eventDraft.repeat,
      ...(this.eventDraft.repeat !== 'none' && this.eventDraft.repeatUntil
        ? { repeatUntil: this.eventDraft.repeatUntil }
        : {}),
      ...(existing?.sourcePlanDate ? { sourcePlanDate: existing.sourcePlanDate } : {}),
    };
    this.events.update((events) =>
      existing ? events.map((event) => (event.id === existing.id ? saved : event)) : [...events, saved],
    );
    this.selectedDate.set(date);
    this.visibleMonth.set(monthStart(date));
    this.closeEventDialog();
    this.persist();
  }

  protected deleteEvent(): void {
    const id = this.eventDraft.id;
    this.events.update((events) => events.filter((event) => event.id !== id));
    this.closeEventDialog();
    this.persist();
  }

  protected closeEventDialog(): void {
    this.eventDialog()?.nativeElement.close();
    this.isEventDialogOpen.set(false);
  }

  protected onEventDialogClose(): void {
    this.isEventDialogOpen.set(false);
  }

  protected onDialogBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeEventDialog();
    }
  }

  protected openCategoryEditor(): void {
    this.categoryFormError.set('');
    this.isCategoryDialogOpen.set(true);
    queueMicrotask(() => this.categoryDialog()?.nativeElement.showModal());
  }

  protected closeCategoryEditor(): void {
    this.categoryDialog()?.nativeElement.close();
    this.isCategoryDialogOpen.set(false);
  }

  protected onCategoryDialogClose(): void {
    this.isCategoryDialogOpen.set(false);
  }

  protected updateCategoryName(id: string, name: string): void {
    const cleanName = name.trim().slice(0, 30);
    if (!cleanName) return;
    this.categories.update((categories) =>
      categories.map((category) => (category.id === id ? { ...category, name: cleanName } : category)),
    );
    this.persist();
  }

  protected updateCategoryColor(id: string, color: string): void {
    if (!/^#[\da-f]{6}$/i.test(color)) return;
    this.categories.update((categories) =>
      categories.map((category) => (category.id === id ? { ...category, color } : category)),
    );
    this.persist();
  }

  protected addCategory(name: string, color: string): void {
    const cleanName = name.trim().slice(0, 30);
    if (!cleanName) {
      this.categoryFormError.set('Enter a category name.');
      return;
    }
    if (this.categories().some((category) => category.name.toLocaleLowerCase('en-GB') === cleanName.toLocaleLowerCase('en-GB'))) {
      this.categoryFormError.set('A category with this name already exists.');
      return;
    }
    this.categories.update((categories) => [
      ...categories,
      { id: `custom-${crypto.randomUUID()}`, name: cleanName, color, locked: false },
    ]);
    this.newCategoryName = '';
    this.categoryFormError.set('');
    this.persist();
  }

  protected deleteCategory(id: string): void {
    const category = this.categories().find((item) => item.id === id);
    if (!category || category.locked) return;
    if (this.events().some((event) => event.categoryId === id)) {
      this.categoryFormError.set('This category has events. Move or delete those events before removing it.');
      return;
    }
    this.categories.update((categories) => categories.filter((item) => item.id !== id));
    this.hiddenCategoryIds.update((ids) => ids.filter((hiddenId) => hiddenId !== id));
    this.categoryFormError.set('');
    this.persist();
  }

  protected startCategoryDrag(id: string): void {
    this.draggedCategory = id;
    this.draggingCategoryId.set(id);
  }

  protected dropCategory(targetId: string): void {
    const sourceId = this.draggedCategory;
    if (!sourceId || sourceId === targetId) return;
    const categories = [...this.categories()];
    const from = categories.findIndex((category) => category.id === sourceId);
    const to = categories.findIndex((category) => category.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = categories.splice(from, 1);
    categories.splice(to, 0, moved);
    this.categories.set(categories);
    this.draggedCategory = null;
    this.draggingCategoryId.set(null);
    this.persist();
  }

  protected stopCategoryDrag(): void {
    this.draggedCategory = null;
    this.draggingCategoryId.set(null);
  }

  protected setAllowance(type: 'vacation' | 'closure', rawValue: string): void {
    const value = Number(rawValue);
    const max = type === 'vacation' ? 60 : 30;
    const allowance = Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : 0;
    if (type === 'vacation') this.vacationAllowance.set(allowance);
    else this.closureAllowance.set(allowance);
    this.persist();
  }

  protected currentPlanMode(): 'vacation' | 'closure' {
    return this.planMode();
  }

  protected choosePlanMode(mode: 'vacation' | 'closure'): void {
    this.planMode.set(mode);
  }

  protected modeHint(): string {
    return this.currentPlanMode() === 'vacation'
      ? 'Select a weekday on the calendar to plan vacation.'
      : 'Select a weekday on the calendar to plan office closure.';
  }

  protected canPlanDate(date: string): boolean {
    return !!parseDate(date) && !this.isWeekend(date) && !holidaysForYear(this.vacationYear())[date];
  }

  protected addPlannedDate(date: string): void {
    if (!this.canPlanDate(date)) return;
    const mode = this.currentPlanMode();
    const entries = this.plan();
    const existing = entries[date];
    if (existing?.type === mode) {
      const next = { ...entries };
      delete next[date];
      this.plan.set(next);
      this.syncApprovedVacations();
      this.notice.set('');
      this.persist();
      return;
    }

    const used = Object.entries(entries).filter(
      ([plannedDate, entry]) =>
        plannedDate.startsWith(`${this.vacationYear()}-`) && entry.type === mode,
    ).length;
    const allowance = mode === 'vacation' ? this.vacationAllowance() : this.closureAllowance();
    if (used >= allowance) {
      this.notice.set(
        `You have planned all ${allowance} available ${mode === 'vacation' ? 'vacation' : 'office closure'} days. Adjust your allowance or remove a day.`,
      );
      return;
    }
    this.plan.set({ ...entries, [date]: { type: mode, approved: false } });
    this.syncApprovedVacations();
    this.notice.set('');
    this.persist();
  }

  protected toggleApproval(date: string): void {
    const entry = this.plan()[date];
    if (!entry || entry.type !== 'vacation') return;
    this.plan.set({ ...this.plan(), [date]: { ...entry, approved: !entry.approved } });
    this.syncApprovedVacations();
    this.persist();
  }

  protected removePlannedDate(date: string): void {
    const next = { ...this.plan() };
    delete next[date];
    this.plan.set(next);
    this.syncApprovedVacations();
    this.notice.set('');
    this.persist();
  }

  protected resetPlan(): void {
    if (!window.confirm(`Clear the planned dates for ${this.vacationYear()} and restore the default allowances (22 vacation days and 5 office closure days)?`)) {
      return;
    }
    const remaining = Object.fromEntries(
      Object.entries(this.plan()).filter(([date]) => !date.startsWith(`${this.vacationYear()}-`)),
    );
    this.plan.set(remaining);
    this.vacationAllowance.set(DEFAULT_DATA.vacationAllowance);
    this.closureAllowance.set(DEFAULT_DATA.closureAllowance);
    this.syncApprovedVacations();
    this.notice.set('');
    this.persist();
  }

  protected async installApp(): Promise<void> {
    if (!this.installPrompt) return;
    await this.installPrompt.prompt();
    this.installPrompt = null;
    this.showInstallButton.set(false);
  }

  private syncApprovedVacations(): void {
    const approvedDates = Object.entries(this.plan())
      .filter(([, entry]) => entry.type === 'vacation' && entry.approved)
      .map(([date]) => date);
    const nextEvents = this.events().filter(
      (event) => !event.sourcePlanDate || approvedDates.includes(event.sourcePlanDate),
    );
    for (const date of approvedDates) {
      const linked = nextEvents.find((event) => event.sourcePlanDate === date);
      if (linked) {
        linked.date = date;
        linked.categoryId = 'vacation';
        linked.title = 'Vacation';
        linked.allDay = true;
        linked.start = '';
        linked.duration = 0;
      } else {
        nextEvents.push({
          id: `approved-vacation-${date}`,
          title: 'Vacation',
          date,
          categoryId: 'vacation',
          allDay: true,
          start: '',
          duration: 0,
          notes: '',
          repeat: 'none',
          sourcePlanDate: date,
        });
      }
    }
    this.events.set(nextEvents);
  }

  private makeMonthCells(month: Date): CalendarCell[] {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const leadingDays = (new Date(year, monthIndex, 1, 12).getDay() + 6) % 7;
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const cellCount = Math.ceil((leadingDays + daysInMonth) / 7) * 7;
    return Array.from({ length: cellCount }, (_, index) => {
      const day = index - leadingDays + 1;
      if (day < 1 || day > daysInMonth) return { date: '', day: 0, outside: true };
      return { date: `${year}-${pad(monthIndex + 1)}-${pad(day)}`, day, outside: false };
    });
  }

  private emptyDraft(): EventDraft {
    return {
      id: '',
      title: '',
      date: localDateKey(new Date()),
      categoryId: 'personal',
      allDay: false,
      start: '09:00',
      duration: '60',
      customDuration: '',
      notes: '',
      repeat: 'none',
      repeatUntil: '',
    };
  }

  private loadStoredData(): void {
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
          this.persist();
          return;
        }
      }
    } catch (error) {
      console.error('Could not read the saved calendar.', error);
      this.notice.set('Could not read the saved calendar. A new calendar was loaded.');
    }
  }

  private applyStoredData(saved: Partial<StoredData>): void {
    this.vacationAllowance.set(normalizeAllowance(saved.vacationAllowance, 22, 60));
    this.closureAllowance.set(normalizeAllowance(saved.closureAllowance, 5, 30));
    this.plan.set(normalizePlan(saved.plan));
    const savedYear = Number(saved.vacationYear);
    this.vacationYear.set(this.vacationYears.includes(savedYear) ? savedYear : VACATION_YEAR);
    this.events.set(normalizeEvents(saved.events));
    this.categories.set(normalizeCategories(saved.categories));
    this.hiddenCategoryIds.set(
      Array.isArray(saved.hiddenCategoryIds)
        ? saved.hiddenCategoryIds.filter((id): id is string => typeof id === 'string')
        : [],
    );
    this.syncApprovedVacations();
  }

  private persist(): void {
    try {
      const data: StoredData = {
        vacationAllowance: this.vacationAllowance(),
        closureAllowance: this.closureAllowance(),
        vacationYear: this.vacationYear(),
        plan: this.plan(),
        events: this.events(),
        categories: this.categories(),
        hiddenCategoryIds: this.hiddenCategoryIds(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      this.notice.update((current) =>
        current === 'Could not save your changes on this device.' ? '' : current,
      );
    } catch (error) {
      console.error('Could not save the calendar.', error);
      this.notice.set('Could not save your changes on this device.');
    }
  }
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function monthStart(dateKey: string): Date {
  const [year, month] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, 1, 12);
}

function parseDate(dateKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

function weekStart(dateKey: string): Date {
  const date = parseDate(dateKey) ?? new Date();
  const dayOffset = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - dayOffset, 12);
}

function recurringOccurrenceDate(event: CalendarEvent, dateKey: string): string | null {
  const eventDate = parseDate(event.date);
  const occurrenceDate = parseDate(dateKey);
  if (!eventDate || !occurrenceDate || dateKey < event.date) return null;
  if (event.repeatUntil && dateKey > event.repeatUntil) return null;

  const dayDifference = Math.round(
    (Date.UTC(occurrenceDate.getFullYear(), occurrenceDate.getMonth(), occurrenceDate.getDate()) -
      Date.UTC(eventDate.getFullYear(), eventDate.getMonth(), eventDate.getDate())) /
      (24 * 60 * 60 * 1000),
  );
  const occurs =
    event.repeat === 'daily'
      ? true
      : event.repeat === 'weekly'
        ? dayDifference % 7 === 0
        : event.repeat === 'monthly'
          ? occurrenceDate.getDate() === eventDate.getDate()
          : event.repeat === 'yearly'
            ? occurrenceDate.getMonth() === eventDate.getMonth() &&
              occurrenceDate.getDate() === eventDate.getDate()
            : dateKey === event.date;
  return occurs ? dateKey : null;
}

function occurrenceDatesBetween(event: CalendarEvent, from: string, to: string): string[] {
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

function repeatCheckEnd(event: CalendarEvent): string {
  const start = parseDate(event.date)!;
  const oneYearOut = new Date(start.getFullYear() + 1, start.getMonth(), start.getDate(), 12);
  const maxDate = localDateKey(oneYearOut);
  return event.repeatUntil && event.repeatUntil < maxDate ? event.repeatUntil : maxDate;
}

function eventRangeForDate(
  event: CalendarEventOccurrence | CalendarEvent,
  date: string,
): { start: number; end: number } | null {
  const occurrence = 'occurrenceDate' in event ? event : eventOccurrenceForDate(event, date);
  if (!occurrence) return null;
  if (occurrence.allDay) return { start: 0, end: 24 * 60 };
  const start = occurrence.displayStart
    ? Number(occurrence.displayStart.slice(0, 2)) * 60 + Number(occurrence.displayStart.slice(3, 5))
    : Number(occurrence.start.slice(0, 2)) * 60 + Number(occurrence.start.slice(3, 5));
  const duration = occurrence.displayDuration;
  return { start, end: start + duration };
}

function eventOccurrenceForDate(event: CalendarEvent, date: string): CalendarEventOccurrence | null {
  const requestedDate = parseDate(date);
  if (!requestedDate) return null;
  const [hours, minutes] = event.start.split(':').map(Number);
  const eventStart = hours * 60 + minutes;
  const eventEnd = eventStart + event.duration;
  const startDates =
    !event.allDay && eventEnd > 24 * 60
      ? [date, dateKeyOffset(requestedDate, -1)]
      : [date];

  for (const startDate of startDates) {
    const occurrenceDate = recurringOccurrenceDate(event, startDate);
    if (!occurrenceDate) continue;
    if (event.allDay) {
      return { ...event, displayStart: '', displayDuration: 0, occurrenceDate };
    }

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
    return {
      ...event,
      displayStart: `${pad(Math.floor(startOfDay / 60))}:${pad(startOfDay % 60)}`,
      displayDuration: segmentEnd - segmentStart,
      occurrenceDate,
    };
  }
  return null;
}

function normalizeAllowance(value: unknown, fallback: number, max: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(max, Math.round(number))) : fallback;
}

function normalizeCategories(raw: unknown): CalendarCategory[] {
  const source = Array.isArray(raw) ? raw : [];
  const categories = new Map<string, CalendarCategory>();
  for (const item of source) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<CalendarCategory>;
    if (
      typeof candidate.id !== 'string' ||
      typeof candidate.name !== 'string' ||
      !/^#[\da-f]{6}$/i.test(candidate.color ?? '')
    ) {
      continue;
    }
    const name = candidate.name.trim().slice(0, 30);
    if (!name) continue;
    const legacyDefaultNames: Record<string, string> = {
      holiday: 'Feriados',
      work: 'Trabalho',
      vacation: 'Férias',
    };
    const defaultCategory = DEFAULT_CATEGORIES.find((category) => category.id === candidate.id);
    categories.set(candidate.id, {
      id: candidate.id,
      name: defaultCategory && legacyDefaultNames[candidate.id] === name ? defaultCategory.name : name,
      color: candidate.color!,
      locked: defaultCategory?.locked ?? candidate.locked === true,
    });
  }
  for (const builtin of DEFAULT_CATEGORIES) {
    const saved = categories.get(builtin.id);
    categories.set(builtin.id, saved ? { ...saved, locked: builtin.locked } : { ...builtin });
  }
  return [...categories.values()];
}

function normalizePlan(raw: unknown): Record<string, PlannedDay> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, PlannedDay> = {};
  for (const [date, value] of Object.entries(raw)) {
    const parsed = parseDate(date);
    if (
      !parsed ||
      [0, 6].includes(parsed.getDay()) ||
      holidaysForYear(parsed.getFullYear())[date]
    ) continue;
    const entry = typeof value === 'string' ? { type: value, approved: false } : value;
    if (!entry || typeof entry !== 'object') continue;
    const candidate = entry as Partial<PlannedDay>;
    if (!['vacation', 'closure'].includes(candidate.type ?? '')) continue;
    result[date] = {
      type: candidate.type as PlannedDay['type'],
      approved: candidate.type === 'vacation' && candidate.approved === true,
    };
  }
  return result;
}

function normalizeEvents(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): CalendarEvent[] => {
    if (!item || typeof item !== 'object') return [];
    const event = item as Partial<CalendarEvent>;
    if (
      typeof event.id !== 'string' ||
      typeof event.title !== 'string' ||
      !event.title.trim() ||
      typeof event.date !== 'string' ||
      !parseDate(event.date) ||
      typeof event.categoryId !== 'string'
    ) {
      return [];
    }
    const allDay = event.allDay === true;
    const repeatRules: RepeatRule[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
    const repeat = repeatRules.includes(event.repeat as RepeatRule)
      ? (event.repeat as RepeatRule)
      : 'none';
    if (
      !allDay &&
      (typeof event.start !== 'string' ||
        !/^\d{2}:\d{2}$/.test(event.start) ||
        !Number.isInteger(event.duration) ||
        Number(event.duration) < 1 ||
        Number(event.duration) > 1440)
    ) {
      return [];
    }
    return [
      {
        id: event.id,
        title: event.title.trim().slice(0, 80),
        date: event.date,
        categoryId: event.categoryId,
        allDay,
        start: allDay ? '' : event.start!,
        duration: allDay ? 0 : Number(event.duration),
        notes: typeof event.notes === 'string' ? event.notes.slice(0, 500) : '',
        repeat,
        ...(repeat !== 'none' && typeof event.repeatUntil === 'string' && parseDate(event.repeatUntil)
          ? { repeatUntil: event.repeatUntil }
          : {}),
        ...(typeof event.sourcePlanDate === 'string' ? { sourcePlanDate: event.sourcePlanDate } : {}),
      },
    ];
  });
}

function holidaysForYear(year: number): Record<string, string> {
  const easter = easterSunday(year);
  const fixedDates: Array<[string, string]> = [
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
  return Object.fromEntries(fixedDates);
}

function makeBridgeSuggestions(
  year: number,
  plan: Record<string, PlannedDay>,
): BridgeSuggestion[] {
  const holidays = holidaysForYear(year);
  const suggestions = new Map<string, BridgeSuggestion>();
  for (const [holidayDate, holidayName] of Object.entries(holidays)) {
    const holiday = parseDate(holidayDate);
    if (!holiday || [0, 6].includes(holiday.getDay())) continue;

    const candidates = Array.from({ length: 7 }, (_, index) => dateKeyOffset(holiday, index - 3))
      .filter((date) => {
        const parsed = parseDate(date)!;
        return (
          date !== holidayDate &&
          date.startsWith(`${year}-`) &&
          ![0, 6].includes(parsed.getDay()) &&
          !holidaysForYear(parsed.getFullYear())[date] &&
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
          !!holidaysForYear(parsed.getFullYear())[date] ||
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
      const suggestion = { holidayName, holidayDate, leaveDates, daysOff };
      const previous = suggestions.get(key);
      if (!previous || suggestion.daysOff > previous.daysOff) suggestions.set(key, suggestion);
    }
  }
  return [...suggestions.values()]
    .sort(
      (first, second) =>
        second.daysOff - first.daysOff ||
        first.leaveDates.length - second.leaveDates.length ||
        first.holidayDate.localeCompare(second.holidayDate),
    )
    .slice(0, 8);
}

function easterSunday(year: number): Date {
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

function dateKeyOffset(date: Date, offset: number): string {
  const moved = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
  return localDateKey(moved);
}

function formatTimeEnd(start: string, duration: number): string {
  const [hours, minutes] = start.split(':').map(Number);
  const total = hours * 60 + minutes + duration;
  const end = total % (24 * 60);
  const formatted = `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
  return total >= 24 * 60 ? `${formatted} (+1 day)` : formatted;
}

function capitalize(value: string): string {
  return value.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase('en-GB'));
}
