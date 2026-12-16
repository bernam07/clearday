import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { DEFAULT_CATEGORIES, normalizeEvents } from './core/models/calendar.models';
import { FirebaseService } from './core/services/firebase.service';
import { PlannerStoreService } from './core/services/planner-store.service';
import {
  buildCalendarIcs,
  buildOutOfOfficeIcs,
  parseCalendarIcs,
  parsePartnerDatesJson,
} from './core/utils/export.utils';
import { eventOccurrencesForDate } from './core/utils/recurrence.utils';
import { WEEK_HOUR_HEIGHT, layoutDayTimedEvents } from './core/utils/week-layout.utils';

describe('App', () => {
  const dateKey = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('creates the calendar with category visibility controls', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.month-grid .month-cell')).not.toBeNull();
    expect(compiled.querySelectorAll('.calendar-category')).toHaveLength(5);
  });

  it('shows the 2027 vacation planner and 13 national holidays', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const tabs = compiled.querySelectorAll<HTMLButtonElement>('.tab');

    tabs[1].click();
    fixture.detectChanges();

    expect(compiled.querySelector('.summary-value')?.textContent).toContain('22');
    expect(compiled.querySelectorAll('.holiday-list li')).toHaveLength(13);
    expect(compiled.querySelectorAll('.vacation-month')).toHaveLength(12);
  });

  it('shows a timed event on each date it spans', () => {
    const eventDate = new Date();
    eventDate.setDate(19);
    const nextDate = new Date(eventDate);
    nextDate.setDate(20);
    localStorage.setItem(
      'plano-calendar-v2',
      JSON.stringify({
        events: [
          {
            id: 'overnight-event',
            title: 'Overnight event',
            date: dateKey(eventDate),
            categoryId: 'personal',
            allDay: false,
            start: '23:30',
            duration: 180,
            notes: '',
          },
        ],
      }),
    );

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const firstDay = compiled.querySelector<HTMLElement>(
      `.month-cell[data-date="${dateKey(eventDate)}"]`,
    );
    const secondDay = compiled.querySelector<HTMLElement>(
      `.month-cell[data-date="${dateKey(nextDate)}"]`,
    );

    expect(firstDay?.textContent).toContain('23:30 Overnight event');
    expect(secondDay?.textContent).toContain('00:00 Overnight event');

    secondDay?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('.agenda-time')?.textContent).toBe('00:00–02:30');
  });

  it('preserves both segments for an overnight daily recurring event', () => {
    const occurrences = eventOccurrencesForDate(
      {
        id: 'night-shift',
        title: 'Night shift',
        date: '2027-01-10',
        categoryId: 'work',
        allDay: false,
        start: '23:00',
        duration: 120,
        notes: '',
        repeat: 'daily',
      },
      '2027-01-11',
    );

    expect(occurrences).toHaveLength(2);
    expect(occurrences[0].displayStart).toBe('00:00');
    expect(occurrences[0].displayDuration).toBe(60);
    expect(occurrences[1].displayStart).toBe('23:00');
    expect(occurrences[1].displayDuration).toBe(60);
  });

  it('clamps monthly recurring events on day 31 to the end of shorter months', () => {
    const febOccurrences = eventOccurrencesForDate(
      {
        id: 'month-end',
        title: 'Month-end report',
        date: '2027-01-31',
        categoryId: 'work',
        allDay: true,
        start: '',
        duration: 0,
        notes: '',
        repeat: 'monthly',
      },
      '2027-02-28',
    );
    expect(febOccurrences).toHaveLength(1);
    expect(febOccurrences[0].title).toBe('Month-end report');
  });

  it('switches between a seven-day week grid and a month agenda', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('.view-switcher button:nth-child(2)')?.click();
    fixture.detectChanges();
    expect(compiled.querySelectorAll('.week-grid .month-cell[data-date]')).toHaveLength(7);

    compiled.querySelector<HTMLButtonElement>('.view-switcher button:nth-child(3)')?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('.agenda-list')).not.toBeNull();
  });

  it('shows recurring events on matching dates until their end date', () => {
    const today = new Date();
    const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1, 12);
    const secondDate = new Date(today.getFullYear(), today.getMonth(), 2, 12);
    const fourthDate = new Date(today.getFullYear(), today.getMonth(), 4, 12);
    localStorage.setItem(
      'plano-calendar-v2',
      JSON.stringify({
        events: [
          {
            id: 'daily-event',
            title: 'Daily event',
            date: dateKey(firstOfMonth),
            categoryId: 'personal',
            allDay: false,
            start: '09:00',
            duration: 60,
            notes: '',
            repeat: 'daily',
            repeatUntil: dateKey(new Date(today.getFullYear(), today.getMonth(), 3, 12)),
          },
        ],
      }),
    );

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(
      compiled.querySelector(`.month-cell[data-date="${dateKey(secondDate)}"]`)?.textContent,
    ).toContain('09:00 Daily event');
    expect(
      compiled.querySelector(`.month-cell[data-date="${dateKey(fourthDate)}"]`)?.textContent,
    ).not.toContain('Daily event');
  });

  it('warns about overlapping event schedules without blocking event entry', async () => {
    const today = dateKey(new Date());
    localStorage.setItem(
      'plano-calendar-v2',
      JSON.stringify({
        events: [
          {
            id: 'existing-event',
            title: 'Existing meeting',
            date: today,
            categoryId: 'work',
            allDay: false,
            start: '09:00',
            duration: 60,
            notes: '',
          },
        ],
      }),
    );
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const dialog = compiled.querySelector<HTMLDialogElement>('app-event-dialog dialog.app-dialog');
    if (dialog) {
      dialog.showModal = () => dialog.setAttribute('open', '');
      dialog.close = () => dialog.removeAttribute('open');
    }

    compiled.querySelector<HTMLButtonElement>('.calendar-controls > .primary-button')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const title = compiled.querySelector<HTMLInputElement>('input[name="eventTitle"]');
    if (title) {
      title.value = 'New meeting';
      title.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(title?.value).toBe('New meeting');
    expect(compiled.querySelector('.conflict-warning')?.textContent).toContain('Existing meeting');
    expect(compiled.querySelector('.conflict-warning')?.textContent).toContain(
      'You can still save it',
    );
    compiled
      .querySelector<HTMLButtonElement>('app-event-dialog .dialog-actions .primary-button')
      ?.click();
    fixture.detectChanges();
    expect(
      (JSON.parse(localStorage.getItem('clearday-calendar-v2') ?? '{}') as { events: unknown[] })
        .events,
    ).toHaveLength(2);
  });

  it('keeps vacation plans and allowances isolated per year and suggests long weekends', () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(PlannerStoreService);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelectorAll<HTMLButtonElement>('.tab')[1].click();
    fixture.detectChanges();

    store.setAllowance('vacation', '25');
    compiled.querySelector<HTMLButtonElement>('.vacation-day[data-date="2027-01-04"]')?.click();
    fixture.detectChanges();
    expect(store.vacationAllowance()).toBe(25);

    const yearSelect = compiled.querySelector<HTMLSelectElement>('.year-picker select');
    if (yearSelect) {
      yearSelect.value = '2028';
      yearSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    fixture.detectChanges();
    expect(compiled.querySelector('.vacation-intro h1')?.textContent).toContain('2028');
    expect(store.vacationAllowance()).toBe(22);
    expect(compiled.querySelector('.selection-count')?.textContent).toBe('0');

    const suggestions = compiled.querySelectorAll<HTMLButtonElement>('.bridge-suggestion');
    expect(suggestions.length).toBeGreaterThan(0);
    suggestions[0].click();
    fixture.detectChanges();
    expect(Number(compiled.querySelector('.selection-count')?.textContent)).toBeGreaterThan(0);

    if (yearSelect) {
      yearSelect.value = '2027';
      yearSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    fixture.detectChanges();
    expect(compiled.querySelector('.selection-count')?.textContent).toBe('1');
    expect(store.vacationAllowance()).toBe(25);
  });

  it('syncs both approved vacations and office closures to the primary calendar', () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(PlannerStoreService);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const tabs = compiled.querySelectorAll<HTMLButtonElement>('.tab');

    tabs[1].click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.vacation-day[data-date="2027-01-04"]')?.click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.approval-button')?.click();
    fixture.detectChanges();

    store.choosePlanMode('closure');
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.vacation-day[data-date="2027-01-05"]')?.click();
    fixture.detectChanges();

    tabs[0].click();
    fixture.detectChanges();

    for (
      let attempt = 0;
      attempt < 24 && !compiled.querySelector('h1')?.textContent?.includes('January 2027');
      attempt++
    ) {
      compiled.querySelector<HTMLButtonElement>('#next-month')?.click();
      fixture.detectChanges();
    }

    expect(
      compiled.querySelector<HTMLElement>('.month-cell[data-date="2027-01-04"]')?.textContent,
    ).toContain('Vacation');
    expect(
      compiled.querySelector<HTMLElement>('.month-cell[data-date="2027-01-05"]')?.textContent,
    ).toContain('Office closure');

    tabs[1].click();
    fixture.detectChanges();
    store.removePlannedDate('2027-01-04');
    store.removePlannedDate('2027-01-05');
    fixture.detectChanges();

    tabs[0].click();
    fixture.detectChanges();
    expect(
      compiled.querySelector('.month-cell[data-date="2027-01-04"]')?.textContent,
    ).not.toContain('Vacation');
    expect(
      compiled.querySelector('.month-cell[data-date="2027-01-05"]')?.textContent,
    ).not.toContain('Office closure');
  });

  it('rejects a multi-day bridge suggestion atomically when remaining balance is insufficient', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    store.setAllowance('vacation', '1');
    store.applyBridgeSuggestion(['2027-01-04', '2027-01-05']);

    expect(store.plannedEntries()).toHaveLength(0);
    expect(store.notice()).toContain('requires 2 vacation days');
  });

  it('adds Carnival and municipal holidays to the holiday count when enabled', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    expect(store.holidayCount()).toBe(13);

    store.setIncludeCarnival(true);
    store.setMunicipalHoliday({ name: "Lisbon (St. Anthony's Day)", month: 6, day: 13 });
    expect(store.holidayCount()).toBe(15);
    expect(store.canPlanDate('2027-06-13')).toBe(false);
  });

  it('auto-reveals a hidden category when saving a new event into it and shows a global notice', () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(PlannerStoreService);
    fixture.detectChanges();

    store.toggleCategoryVisibility('work', false);
    expect(store.isCategoryVisible('work')).toBe(false);

    store.saveEvent({
      id: 'hidden-cat-event',
      title: 'Quarterly review',
      date: dateKey(new Date()),
      categoryId: 'work',
      allDay: false,
      start: '11:00',
      duration: 60,
      notes: '',
      repeat: 'none',
    });
    fixture.detectChanges();

    expect(store.isCategoryVisible('work')).toBe(true);
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.notice-banner')?.textContent).toContain('turned back on');

    compiled.querySelector<HTMLButtonElement>('.notice-dismiss')?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('.notice-banner')).toBeNull();
  });

  it('uses an in-app confirmation prompt for resetting only the active planning year', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    store.togglePlannedDate('2027-01-04');
    store.setVacationYear(2028);
    store.togglePlannedDate('2028-01-03');

    store.requestResetPlanForCurrentYear();
    expect(store.pendingConfirm()?.title).toContain('Reset 2028 plan');
    store.resolveConfirm(true);

    expect(store.plannedEntries()).toHaveLength(0);
    store.setVacationYear(2027);
    expect(store.plannedEntries()).toHaveLength(1);
  });

  it('updates meta[name="color-scheme"] cleanly for light, dark, and system themes', () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(PlannerStoreService);
    fixture.detectChanges();

    store.setTheme('light');
    fixture.detectChanges();
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe(
      'light',
    );

    store.setTheme('dark');
    fixture.detectChanges();
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe(
      'dark',
    );

    store.setTheme('system');
    fixture.detectChanges();
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe(
      'light dark',
    );
  });

  it('deduplicates long-weekend suggestions to one best option per holiday', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    const suggestions = store.bridgeSuggestions();
    const holidayDates = suggestions.map((s) => s.holidayDate);
    expect(new Set(holidayDates).size).toBe(holidayDates.length);
  });

  it('positions overlapping weekly timed events proportionally and side-by-side', () => {
    const positioned = layoutDayTimedEvents(
      [
        {
          id: 'a',
          title: 'Deep work',
          date: '2027-01-04',
          categoryId: 'work',
          allDay: false,
          start: '09:00',
          duration: 120,
          notes: '',
          repeat: 'none',
          displayStart: '09:00',
          displayDuration: 120,
          occurrenceDate: '2027-01-04',
          occurrenceKey: 'a',
        },
        {
          id: 'b',
          title: 'Standup',
          date: '2027-01-04',
          categoryId: 'work',
          allDay: false,
          start: '10:00',
          duration: 60,
          notes: '',
          repeat: 'none',
          displayStart: '10:00',
          displayDuration: 60,
          occurrenceDate: '2027-01-04',
          occurrenceKey: 'b',
        },
      ],
      WEEK_HOUR_HEIGHT,
    );

    expect(positioned).toHaveLength(2);
    expect(positioned[0].topPx).toBe(9 * WEEK_HOUR_HEIGHT);
    expect(positioned[0].heightPx).toBe(2 * WEEK_HOUR_HEIGHT - 2);
    expect(positioned[0].columnCount).toBe(2);
    expect(positioned[0].leftPercent).toBe(0);
    expect(positioned[1].topPx).toBe(10 * WEEK_HOUR_HEIGHT);
    expect(positioned[1].heightPx).toBe(WEEK_HOUR_HEIGHT - 2);
    expect(positioned[1].leftPercent).toBe(50);
    expect(positioned[1].widthPercent).toBe(50);
  });

  it('opens the event dialog pre-filled with the clicked hour slot in week view', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const dialog = compiled.querySelector<HTMLDialogElement>('app-event-dialog dialog.app-dialog');
    if (dialog) {
      dialog.showModal = () => dialog.setAttribute('open', '');
      dialog.close = () => dialog.removeAttribute('open');
    }

    compiled.querySelector<HTMLButtonElement>('.view-switcher button:nth-child(2)')?.click();
    fixture.detectChanges();

    const slot = compiled.querySelector<HTMLButtonElement>(
      '.week-day-column .week-hour-slot[data-hour="14"]',
    );
    expect(slot).not.toBeNull();
    slot?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    const startInput = compiled.querySelector<HTMLInputElement>('input[name="eventStart"]');
    expect(startInput?.value).toBe('14:00');
  });

  it('does not leak the calendar UI while Firebase auth state is still resolving', () => {
    const firebase = TestBed.inject(FirebaseService);
    (firebase as { isConfigured: boolean }).isConfigured = true;
    firebase.authReady.set(false);
    firebase.user.set(null);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.auth-splash')).not.toBeNull();
    expect(compiled.querySelector('.app-shell')).toBeNull();

    firebase.authReady.set(true);
    fixture.detectChanges();

    expect(compiled.querySelector('app-auth-gate')).not.toBeNull();
    expect(compiled.querySelector('.app-shell')).toBeNull();
  });

  it('clears local storage and in-memory user data on signOut', async () => {
    const store = TestBed.inject(PlannerStoreService);
    store.saveEvent({
      id: 'private-event',
      title: 'Private medical appointment',
      date: '2027-02-10',
      categoryId: 'personal',
      allDay: false,
      start: '10:00',
      duration: 60,
      notes: '',
      repeat: 'none',
    });
    store.togglePlannedDate('2027-01-04');
    expect(localStorage.getItem('clearday-calendar-v2')).not.toBeNull();

    await store.signOut();

    expect(store.events()).toHaveLength(0);
    expect(Object.keys(store.plan())).toHaveLength(0);
    expect(localStorage.getItem('clearday-calendar-v2')).toBeNull();
    expect(localStorage.getItem('clearday-local-mode')).toBeNull();
  });

  it('truncates long vacation notes to 80 chars on synced calendar titles and preserves full note', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    store.togglePlannedDate('2027-01-04');
    const longNote = 'A'.repeat(110);
    store.updatePlannedDayNote('2027-01-04', longNote);
    store.toggleApproval('2027-01-04');

    const synced = store.events().find((e) => e.sourcePlanDate === '2027-01-04');
    expect(synced).toBeDefined();
    expect(synced!.title.length).toBe(80);
    expect(synced!.notes).toBe(longNote);
  });

  it('sanitizes unsafe IDs, invalid timestamps, and out-of-order repeatUntil in normalizeEvents', () => {
    const normalized = normalizeEvents([
      {
        id: 'bad/id\r\ninject',
        title: 'Imported event',
        date: '2027-05-10',
        categoryId: 'work',
        allDay: true,
        start: '',
        duration: 0,
        notes: '',
        repeat: 'weekly',
        repeatUntil: '2027-05-01',
        createdAt: 'not-a-timestamp',
        updatedAt: 'invalid',
      },
    ]);

    expect(normalized).toHaveLength(1);
    expect(normalized[0].id).not.toContain('/');
    expect(normalized[0].id).not.toMatch(/[\r\n]/);
    expect(normalized[0].repeatUntil).toBeNull();
    expect(normalized[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('sanitizes ICS UIDs and uses DATE-format UNTIL for recurring all-day events', () => {
    const ics = buildCalendarIcs(
      [
        {
          id: 'evt-1\r\nSUMMARY:Injected',
          title: 'Holiday trip',
          date: '2027-06-01',
          categoryId: 'vacation',
          allDay: true,
          start: '',
          duration: 0,
          notes: '',
          repeat: 'daily',
          repeatUntil: '2027-06-05',
        },
      ],
      DEFAULT_CATEGORIES,
    );

    expect(ics).not.toContain('\r\nSUMMARY:Injected');
    expect(ics).toContain('RRULE:FREQ=DAILY;UNTIL=20270605');
    expect(ics).not.toContain('UNTIL=20270605T');
  });

  it('prevents keyboard and ctrl+wheel zoom shortcuts', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const keyZoomIn = new KeyboardEvent('keydown', { key: '+', ctrlKey: true, cancelable: true });
    window.dispatchEvent(keyZoomIn);
    expect(keyZoomIn.defaultPrevented).toBe(true);

    const wheelZoom = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true });
    window.dispatchEvent(wheelZoom);
    expect(wheelZoom.defaultPrevented).toBe(true);

    fixture.destroy();
  });

  it('toggles week view between 24h and workday hours even when off-hours events exist', () => {
    const today = dateKey(new Date());
    const store = TestBed.inject(PlannerStoreService);
    store.saveEvent({
      id: 'late-night',
      title: 'Late flight',
      date: today,
      categoryId: 'personal',
      allDay: false,
      start: '23:00',
      duration: 60,
      notes: '',
      repeat: 'none',
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('.view-switcher button:nth-child(2)')?.click();
    fixture.detectChanges();

    const toggle = compiled.querySelector<HTMLButtonElement>('.week-hours-toggle');
    expect(toggle?.textContent?.trim()).toBe('24h');
    expect(compiled.querySelectorAll('.week-time-label')).toHaveLength(24);

    toggle?.click();
    fixture.detectChanges();

    expect(toggle?.textContent?.trim()).toBe('Day');
    expect(compiled.querySelectorAll('.week-time-label')).toHaveLength(15);

    toggle?.click();
    fixture.detectChanges();

    expect(toggle?.textContent?.trim()).toBe('24h');
    expect(compiled.querySelectorAll('.week-time-label')).toHaveLength(24);
  });

  it('renders multi-day events across every covered day', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.saveEvent({
      id: 'trip-algarve',
      title: 'Algarve trip',
      date: '2027-08-10',
      endDate: '2027-08-12',
      categoryId: 'personal',
      allDay: true,
      start: '',
      duration: 0,
      notes: '',
      repeat: 'none',
    });

    const day1 = eventOccurrencesForDate(store.events()[0], '2027-08-10');
    const day2 = eventOccurrencesForDate(store.events()[0], '2027-08-11');
    const day3 = eventOccurrencesForDate(store.events()[0], '2027-08-12');
    const day4 = eventOccurrencesForDate(store.events()[0], '2027-08-13');

    expect(day1).toHaveLength(1);
    expect(day1[0].spanDayIndex).toBe(0);
    expect(day1[0].spanDayCount).toBe(3);
    expect(day2[0].spanDayIndex).toBe(1);
    expect(day3[0].spanDayIndex).toBe(2);
    expect(day4).toHaveLength(0);
  });

  it('supports single-occurrence and following-occurrence exceptions on recurring events', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.saveEvent({
      id: 'weekly-gym',
      title: 'Gym',
      date: '2027-03-01',
      categoryId: 'personal',
      allDay: false,
      start: '18:00',
      duration: 60,
      notes: '',
      repeat: 'weekly',
    });

    // Skip only 2027-03-08
    store.deleteEventWithScope('weekly-gym', 'single', '2027-03-08');
    expect(eventOccurrencesForDate(store.events()[0], '2027-03-01')).toHaveLength(1);
    expect(eventOccurrencesForDate(store.events()[0], '2027-03-08')).toHaveLength(0);
    expect(eventOccurrencesForDate(store.events()[0], '2027-03-15')).toHaveLength(1);

    // Edit 2027-03-15 and following to 19:00
    store.saveEventWithScope(
      {
        ...store.events()[0],
        date: '2027-03-15',
        start: '19:00',
      },
      'following',
      '2027-03-15',
    );
    expect(store.events()).toHaveLength(2);
    expect(store.events()[0].repeatUntil).toBe('2027-03-14');
    expect(store.events()[1].date).toBe('2027-03-15');
    expect(store.events()[1].start).toBe('19:00');
  });

  it('searches events globally across any month/year and supports Undo on delete', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.saveEvent({
      id: 'future-dentist',
      title: 'Dentist checkup',
      date: '2028-11-20',
      categoryId: 'personal',
      allDay: false,
      start: '15:00',
      duration: 45,
      notes: 'Bring X-ray',
      repeat: 'none',
    });

    store.setSearchQuery('dentist');
    expect(store.globalSearchResults().some((r) => r.date === '2028-11-20')).toBe(true);

    store.deleteEvent('future-dentist');
    expect(store.events()).toHaveLength(0);
    expect(store.noticeAction()?.label).toBe('Undo');

    store.runNoticeAction();
    expect(store.events()).toHaveLength(1);
    expect(store.events()[0].id).toBe('future-dentist');
  });

  it('parses multi-day, recurring, EXDATE, and VALARM events from .ics files', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'SUMMARY:Team Retreat',
      'DTSTART;VALUE=DATE:20270901',
      'DTEND;VALUE=DATE:20270904',
      'CATEGORIES:Work',
      'DESCRIPTION:Offsite\\, bring laptop',
      'BEGIN:VALARM',
      'TRIGGER:-PT30M',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Standup',
      'DTSTART:20270906T093000',
      'DTEND:20270906T100000',
      'RRULE:FREQ=WEEKLY;UNTIL=20271001',
      'EXDATE:20270913T093000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const imported = parseCalendarIcs(ics, DEFAULT_CATEGORIES);
    expect(imported).toHaveLength(2);
    expect(imported[0].title).toBe('Team Retreat');
    expect(imported[0].date).toBe('2027-09-01');
    expect(imported[0].endDate).toBe('2027-09-03');
    expect(imported[0].categoryId).toBe('work');
    expect(imported[0].notes).toBe('Offsite, bring laptop');
    expect(imported[0].reminderMinutes).toBe(30);

    expect(imported[1].title).toBe('Standup');
    expect(imported[1].start).toBe('09:30');
    expect(imported[1].duration).toBe(30);
    expect(imported[1].repeat).toBe('weekly');
    expect(imported[1].repeatUntil).toBe('2027-10-01');
    expect(imported[1].exdates).toEqual(['2027-09-13']);
  });

  it('moves dragged week occurrences and detaches recurring occurrences with Undo', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.saveEvent({
      id: 'recurring-call',
      title: 'Weekly sync',
      date: '2027-04-05',
      categoryId: 'work',
      allDay: false,
      start: '10:00',
      duration: 60,
      notes: '',
      repeat: 'weekly',
    });

    const occ = eventOccurrencesForDate(store.events()[0], '2027-04-12')[0];
    store.moveEventOccurrence(occ, '2027-04-13', '14:00');

    expect(store.events()).toHaveLength(2);
    expect(store.events()[0].exdates).toContain('2027-04-12');
    expect(store.events()[1].date).toBe('2027-04-13');
    expect(store.events()[1].start).toBe('14:00');

    // Undo restores the original series cleanly
    store.runNoticeAction();
    expect(store.events()).toHaveLength(1);
    expect(store.events()[0].exdates ?? []).not.toContain('2027-04-12');
  });

  it('tracks carryover balance (consumed Jan-Apr), half-days (0.5), and non-deductible layers', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    store.setCarryoverAllowance('3');
    expect(store.totalVacationAllowance()).toBe(25);
    expect(store.carryoverRemaining()).toBe(3);

    // Schedule 1 full day in Jan + 0.5 PM day in Jan
    store.togglePlannedDate('2027-01-04');
    store.choosePlanPortion('pm');
    store.togglePlannedDate('2027-01-05');
    expect(store.vacationUsed()).toBe(1.5);
    expect(store.carryoverUsed()).toBe(1.5);
    expect(store.carryoverRemaining()).toBe(1.5);
    expect(store.vacationRemaining()).toBe(23.5);

    // Approve the PM half-day and verify timed 14:00-18:00 sync
    store.toggleApproval('2027-01-05');
    const syncedHalf = store.events().find((e) => e.sourcePlanDate === '2027-01-05');
    expect(syncedHalf?.allDay).toBe(false);
    expect(syncedHalf?.start).toBe('14:00');
    expect(syncedHalf?.duration).toBe(240);

    // Non-deductible Remote day should NOT consume vacation or closure balance
    store.choosePlanMode('remote');
    store.togglePlannedDate('2027-01-06');
    expect(store.vacationUsed()).toBe(1.5);
    expect(store.closureUsed()).toBe(0);
  });

  it('detects 10-workday stretch rule, work conflicts, regional holidays, HR kit, scenarios, and partner overlay', () => {
    const store = TestBed.inject(PlannerStoreService);
    store.setVacationYear(2027);
    store.setIncludeAzores(true);
    store.setIncludeMadeira(true);
    expect(store.holidayCount()).toBe(15);

    // Add a calendar event that will conflict with planned vacation
    store.saveEvent({
      id: 'work-review',
      title: 'Quarterly review',
      date: '2027-08-02',
      categoryId: 'work',
      allDay: false,
      start: '11:00',
      duration: 60,
      notes: '',
      repeat: 'none',
    });

    // Book 10 consecutive workdays (Aug 2 - Aug 13, 2027)
    const dates = [
      '2027-08-02', '2027-08-03', '2027-08-04', '2027-08-05', '2027-08-06',
      '2027-08-09', '2027-08-10', '2027-08-11', '2027-08-12', '2027-08-13',
    ];
    for (const d of dates) store.togglePlannedDate(d);

    expect(store.hasTenDayStretch()).toBe(true);
    expect(store.vacationWorkConflicts().some((c) => c.title === 'Quarterly review')).toBe(true);

    const ptRequest = store.buildManagerRequestText('pt', true);
    expect(ptRequest).toContain('10 dias úteis');
    const oooPt = store.buildOutOfOfficeText('pt');
    expect(oooPt).toContain('Regresso');

    // Approve and build OOO ICS
    store.approveAllVacations();
    const oooIcs = buildOutOfOfficeIcs(Object.values(store.plan()), 2027);
    expect(oooIcs).toContain('X-MICROSOFT-CDO-BUSYSTATUS:OOF');

    // Scenarios save & reload
    store.saveCurrentAsScenario('Summer plan');
    expect(store.scenariosForActiveYear()).toHaveLength(1);
    store.removePlannedDate('2027-08-02');
    expect(store.vacationUsed()).toBe(9);
    store.loadScenario(store.scenariosForActiveYear()[0].id);
    expect(store.vacationUsed()).toBe(10);

    // Partner overlay
    const overlay = parsePartnerDatesJson(
      JSON.stringify({ year: 2027, label: 'Ana', dates: ['2027-08-02', '2027-08-03'] }),
      2027,
    );
    expect(overlay).not.toBeNull();
    store.setPartnerOverlay(overlay!);
    expect(store.sharedPartnerOverlapDates()).toEqual(['2027-08-02', '2027-08-03']);
  });
});
