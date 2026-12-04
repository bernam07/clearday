import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  const dateKey = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
    })
      .compileComponents();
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

    expect(compiled.querySelector(`.month-cell[data-date="${dateKey(secondDate)}"]`)?.textContent)
      .toContain('09:00 Daily event');
    expect(compiled.querySelector(`.month-cell[data-date="${dateKey(fourthDate)}"]`)?.textContent)
      .not.toContain('Daily event');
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
    const dialog = compiled.querySelector<HTMLDialogElement>('dialog.app-dialog');
    if (dialog) {
      dialog.showModal = () => dialog.setAttribute('open', '');
      dialog.close = () => {};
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
    expect(compiled.querySelector('.conflict-warning')?.textContent).toContain('You can still save it');
    compiled.querySelector<HTMLButtonElement>('.dialog-actions .primary-button')?.click();
    fixture.detectChanges();
    expect(
      (JSON.parse(localStorage.getItem('plano-calendar-v2') ?? '{}') as { events: unknown[] }).events,
    ).toHaveLength(2);
  });

  it('keeps vacation plans by year and suggests long weekends', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelectorAll<HTMLButtonElement>('.tab')[1].click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.vacation-day[data-date="2027-01-04"]')?.click();
    fixture.detectChanges();

    const yearSelect = compiled.querySelector<HTMLSelectElement>('.year-picker select');
    if (yearSelect) {
      yearSelect.value = '2028';
      yearSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    fixture.detectChanges();
    expect(compiled.querySelector('.vacation-intro h1')?.textContent).toContain('2028');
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
  });

  it('adds an approved vacation to the primary calendar and removes it when unplanned', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const tabs = compiled.querySelectorAll<HTMLButtonElement>('.tab');

    tabs[1].click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.vacation-day[data-date="2027-01-04"]')?.click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.approval-button')?.click();
    fixture.detectChanges();
    tabs[0].click();
    fixture.detectChanges();

    for (let attempt = 0; attempt < 24 && !compiled.querySelector('h1')?.textContent?.includes('January 2027'); attempt++) {
      compiled.querySelector<HTMLButtonElement>('#next-month')?.click();
      fixture.detectChanges();
    }

    const approvedCell = compiled.querySelector<HTMLElement>('.month-cell[data-date="2027-01-04"]');
    expect(approvedCell?.textContent).toContain('Vacation');
    tabs[1].click();
    fixture.detectChanges();
    compiled.querySelector<HTMLButtonElement>('.remove-day')?.click();
    fixture.detectChanges();
    tabs[0].click();
    fixture.detectChanges();
    expect(compiled.querySelector('.month-cell[data-date="2027-01-04"]')?.textContent).not.toContain('Vacation');
  });
});
