import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CalendarEvent,
  CalendarEventOccurrence,
  RepeatRule,
} from '../../core/models/calendar.models';
import {
  GlobalSearchResult,
  PlannerStoreService,
} from '../../core/services/planner-store.service';
import {
  LONG_DATE_FORMAT,
  SHORT_DATE_FORMAT,
  dateKeyOffset,
  formatTimeEnd,
  isWeekendDate,
  localDateKey,
  pad,
  parseDate,
} from '../../core/utils/date.utils';
import {
  PositionedWeekEvent,
  WEEK_DEFAULT_END_HOUR,
  WEEK_DEFAULT_START_HOUR,
  WEEK_HOUR_HEIGHT,
  layoutDayTimedEvents,
  timeToMinutes,
} from '../../core/utils/week-layout.utils';

interface WeekColumnViewModel {
  date: string;
  day: number;
  weekday: string;
  isToday: boolean;
  isWeekend: boolean;
  isSelected: boolean;
  ariaLabel: string;
  allDayEvents: CalendarEventOccurrence[];
  timedEvents: PositionedWeekEvent[];
}

@Component({
  selector: 'app-calendar-view',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-view" aria-label="Main calendar">
      <div class="calendar-toolbar">
        <div class="month-title-wrap">
          <h1>{{ store.calendarHeading() }}</h1>
        </div>

        <div class="calendar-controls">
          <div class="search-wrap">
            <div class="search-field" [class.has-query]="!!store.searchQuery().trim()">
              <svg class="search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="7" cy="7" r="4.75" stroke="currentColor" stroke-width="1.6" />
                <path d="M10.8 10.8L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              </svg>
              <input
                type="search"
                placeholder="Search all events"
                aria-label="Search events"
                [ngModel]="store.searchQuery()"
                (ngModelChange)="onSearchInput($event)"
                (focus)="searchFocused.set(true)"
                (keydown.escape)="clearSearch()"
              />
              @if (store.searchQuery().trim()) {
                <span class="search-count" aria-live="polite">
                  {{ store.visibleSearchMatchCount() }}
                </span>
                <button
                  class="search-clear"
                  type="button"
                  aria-label="Clear search"
                  (click)="clearSearch()"
                >
                  ×
                </button>
              }
            </div>

            @if (searchFocused() && store.searchQuery().trim()) {
              <div class="search-dropdown" role="listbox" aria-label="Global search results">
                @for (item of store.globalSearchResults(); track item.key) {
                  <button
                    type="button"
                    class="search-result-item"
                    [style.--category-color]="store.categoryById(item.categoryId).color"
                    (click)="jumpToSearchResult(item)"
                  >
                    <span class="search-result-dot"></span>
                    <span class="search-result-main">
                      <strong>{{ item.title }}</strong>
                      <small>{{ formatShortDate(item.date) }} · {{ item.timeLabel }}</small>
                    </span>
                  </button>
                } @empty {
                  <p class="search-empty">No events found across your calendar.</p>
                }
              </div>
            }
          </div>

          <div class="view-switcher" role="group" aria-label="Calendar view">
            <button
              type="button"
              [class.is-active]="store.calendarView() === 'month'"
              [attr.aria-pressed]="store.calendarView() === 'month'"
              (click)="store.setCalendarView('month')"
            >
              Month
            </button>
            <button
              type="button"
              [class.is-active]="store.calendarView() === 'week'"
              [attr.aria-pressed]="store.calendarView() === 'week'"
              (click)="store.setCalendarView('week')"
            >
              Week
            </button>
            <button
              type="button"
              [class.is-active]="store.calendarView() === 'agenda'"
              [attr.aria-pressed]="store.calendarView() === 'agenda'"
              (click)="store.setCalendarView('agenda')"
            >
              Agenda
            </button>
          </div>

          <div class="period-nav month-navigation" aria-label="Navigate calendar">
            <button
              id="previous-month"
              class="period-step"
              type="button"
              [attr.aria-label]="store.calendarView() === 'week' ? 'Previous week' : 'Previous month'"
              (click)="store.previousPeriod()"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M9.75 3.75L5.5 8l4.25 4.25" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <button
              id="today-button"
              class="today-button"
              type="button"
              (click)="store.goToToday()"
            >
              Today
            </button>
            <button
              id="next-month"
              class="period-step"
              type="button"
              [attr.aria-label]="store.calendarView() === 'week' ? 'Next week' : 'Next month'"
              (click)="store.nextPeriod()"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M6.25 3.75L10.5 8l-4.25 4.25" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>

          <button
            class="primary-button"
            type="button"
            (click)="newEvent.emit({ date: store.selectedDate() })"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            New event
          </button>
        </div>
      </div>

      <div class="calendar-layout">
        @if (store.calendarView() === 'month') {
          <section
            class="month-card"
            aria-label="Month view"
            (touchstart)="onSwipeStart($event)"
            (touchend)="onSwipeEnd($event, 'month')"
          >
            <div class="weekday-row" aria-hidden="true">
              @for (weekday of weekdays; track $index) {
                <span>{{ weekday }}</span>
              }
            </div>
            <div class="month-grid">
              @for (
                cell of store.monthCells();
                track cell.outside ? 'out-' + $index : cell.date
              ) {
                @if (cell.outside) {
                  <div class="month-cell is-outside" aria-hidden="true"></div>
                } @else {
                  @let cellEvents = store.eventsForDate(cell.date);
                  <div
                    class="month-cell"
                    role="button"
                    tabindex="0"
                    [class.is-today]="isToday(cell.date)"
                    [class.is-selected]="store.selectedDate() === cell.date"
                    [class.is-weekend]="isWeekend(cell.date)"
                    [attr.data-date]="cell.date"
                    [attr.aria-label]="dateLabel(cell.date)"
                    (click)="store.selectDate(cell.date)"
                    (keydown.enter)="store.selectDate(cell.date)"
                    (keydown.space)="$event.preventDefault(); store.selectDate(cell.date)"
                  >
                    <span class="cell-day-number">{{ cell.day }}</span>

                    <div class="cell-events">
                      @for (event of cellEvents.slice(0, 3); track event.occurrenceKey) {
                        @if (event.isHoliday || event.sourcePlanDate) {
                          <span
                            class="event-chip"
                            [class.holiday-chip]="event.isHoliday"
                            [style.--category-color]="store.categoryById(event.categoryId).color"
                            [title]="event.title"
                          >
                            {{ event.title }}
                          </span>
                        } @else {
                          <button
                            type="button"
                            class="event-chip"
                            [class.is-multiday]="(event.spanDayCount ?? 1) > 1"
                            [style.--category-color]="store.categoryById(event.categoryId).color"
                            [title]="event.title"
                            (click)="onChipClick($event, event)"
                          >
                            {{ event.repeat !== 'none' ? '↻ ' : '' }}{{ (event.spanDayCount ?? 1) > 1 ? event.title + ' (' + ((event.spanDayIndex ?? 0) + 1) + '/' + event.spanDayCount + ')' : event.allDay ? event.title : event.displayStart + ' ' + event.title }}
                          </button>
                        }
                      }
                    </div>

                    @if (cellEvents.length > 3) {
                      <span class="more-events">+{{ cellEvents.length - 3 }} more</span>
                    }
                  </div>
                }
              }
            </div>
          </section>
        } @else if (store.calendarView() === 'week') {
          <section
            class="month-card week-timeline-card"
            aria-label="Week view"
            (touchstart)="onSwipeStart($event)"
            (touchend)="onSwipeEnd($event, 'week')"
          >
            <div class="week-sticky-top">
              <div class="week-header-row">
                <div class="week-gutter-header">
                  <button
                    type="button"
                    class="week-hours-toggle"
                    [class.is-active]="effectiveFullDay()"
                    [attr.aria-pressed]="effectiveFullDay()"
                    [title]="effectiveFullDay() ? 'Show 07:00–22:00' : 'Show full 24 hours'"
                    (click)="toggleFullDayHours()"
                  >
                    {{ effectiveFullDay() ? '24h' : 'Day' }}
                  </button>
                </div>
                @for (col of weekColumns(); track col.date) {
                  <button
                    type="button"
                    class="week-day-header"
                    [class.is-today]="col.isToday"
                    [class.is-selected]="col.isSelected"
                    [class.is-weekend]="col.isWeekend"
                    [attr.aria-label]="col.ariaLabel"
                    (click)="store.selectDate(col.date)"
                  >
                    <span class="week-header-dow">{{ col.weekday }}</span>
                    <span class="week-header-num">{{ col.day }}</span>
                  </button>
                }
              </div>

              @if (weekHasAllDayEvents()) {
                <div class="week-allday-row" aria-label="All-day events">
                  <div class="week-gutter-label">All day</div>
                  @for (col of weekColumns(); track col.date) {
                    <div
                      class="week-allday-cell"
                      [class.is-weekend]="col.isWeekend"
                      [class.is-selected]="col.isSelected"
                      (click)="store.selectDate(col.date)"
                    >
                      @for (event of col.allDayEvents; track event.occurrenceKey) {
                        @if (event.isHoliday || event.sourcePlanDate) {
                          <span
                            class="event-chip"
                            [class.holiday-chip]="event.isHoliday"
                            [style.--category-color]="store.categoryById(event.categoryId).color"
                            [title]="event.title"
                          >
                            {{ event.title }}
                          </span>
                        } @else {
                          <button
                            type="button"
                            class="event-chip"
                            [style.--category-color]="store.categoryById(event.categoryId).color"
                            [title]="event.title"
                            (click)="onChipClick($event, event)"
                          >
                            {{ event.repeat !== 'none' ? '↻ ' : '' }}{{ event.title }}
                          </button>
                        }
                      }
                    </div>
                  }
                </div>
              }
            </div>

            <div
              class="week-body-grid week-grid"
              [style.--hour-height.px]="hourHeight"
              [style.height.px]="visibleTimelineHeight()"
            >
              <div class="week-time-axis" aria-hidden="true">
                @for (hour of visibleHours(); track hour) {
                  <div class="week-time-label" [style.height.px]="hourHeight">
                    <span>{{ hour === visibleStartHour() ? '' : formatHourLabel(hour) }}</span>
                  </div>
                }
              </div>

              @for (col of weekColumns(); track col.date) {
                <div
                  class="week-day-column month-cell"
                  [class.is-today]="col.isToday"
                  [class.is-selected]="col.isSelected"
                  [class.is-weekend]="col.isWeekend"
                  [attr.data-date]="col.date"
                >
                  @for (hour of visibleHours(); track hour) {
                    <button
                      type="button"
                      class="week-hour-slot"
                      [class.is-drop-target]="dropTargetKey() === col.date + '::' + hour"
                      [style.height.px]="hourHeight"
                      [attr.data-hour]="hour"
                      [attr.aria-label]="'Add event on ' + col.ariaLabel + ' at ' + formatHourLabel(hour)"
                      (click)="onHourSlotClick(col.date, hour)"
                      (dragover)="onSlotDragOver($event, col.date, hour)"
                      (dragleave)="onSlotDragLeave(col.date, hour)"
                      (drop)="onSlotDrop($event, col.date, hour)"
                    ></button>
                  }

                  @if (col.isToday && showNowLine()) {
                    <div
                      class="week-now-line"
                      [style.top.px]="nowLineTopPx()"
                      aria-hidden="true"
                    >
                      <i></i>
                    </div>
                  }

                  <div class="week-events-layer">
                    @for (item of col.timedEvents; track item.event.occurrenceKey) {
                      <button
                        type="button"
                        class="week-event-block"
                        [class.is-compact]="item.compact"
                        [class.is-dragging]="draggingEvent()?.occurrenceKey === item.event.occurrenceKey"
                        [draggable]="!item.event.isHoliday && !item.event.sourcePlanDate"
                        [style.--category-color]="store.categoryById(item.event.categoryId).color"
                        [style.top.px]="item.topPx"
                        [style.height.px]="item.heightPx"
                        [style.left.%]="item.leftPercent"
                        [style.width.%]="item.widthPercent"
                        [title]="item.event.title + ' (' + formatEventTime(item.event) + ')'"
                        (dragstart)="onEventDragStart($event, item.event)"
                        (dragend)="onEventDragEnd()"
                        (click)="onChipClick($event, item.event)"
                      >
                        <span class="week-event-title">
                          @if (item.event.repeat !== 'none') {
                            <span class="repeat-mark" aria-hidden="true">↻</span>
                          }
                          {{ item.event.title }}
                        </span>
                        @if (!item.compact) {
                          <span class="week-event-time">{{ formatEventTime(item.event) }}</span>
                        }
                        @if (item.showNotes) {
                          <span class="week-event-notes">{{ item.event.notes }}</span>
                        }
                      </button>
                    }
                  </div>
                </div>
              }
            </div>
          </section>
        } @else {
          <section class="agenda-list" aria-label="Agenda view">
            @for (date of store.agendaDates(); track date.date) {
              <article class="agenda-date-group">
                <button
                  class="agenda-date-heading"
                  type="button"
                  [class.is-today]="isToday(date.date)"
                  (click)="store.selectDate(date.date)"
                >
                  {{ dateLabel(date.date) }}
                </button>
                @for (event of store.eventsForDate(date.date); track event.occurrenceKey) {
                  @if (event.isHoliday || event.sourcePlanDate) {
                    <div
                      class="agenda-event"
                      [style.--category-color]="store.categoryById(event.categoryId).color"
                    >
                      <span class="agenda-time">{{ formatEventTime(event) }}</span>
                      <span class="agenda-description">
                        <strong>{{ event.title }}</strong>
                        <small>
                          {{ event.isHoliday ? 'Portugal holiday' : store.categoryById(event.categoryId).name }}
                          {{ event.repeat !== 'none' ? ' · ' + formatRepeat(event.repeat) : '' }}
                        </small>
                      </span>
                    </div>
                  } @else {
                    <button
                      class="agenda-event"
                      type="button"
                      [style.--category-color]="store.categoryById(event.categoryId).color"
                      (click)="editEvent.emit(event)"
                    >
                      <span class="agenda-time">{{ formatEventTime(event) }}</span>
                      <span class="agenda-description">
                        <strong>{{ event.title }}</strong>
                        <small>
                          {{ store.categoryById(event.categoryId).name }}
                          {{ event.repeat !== 'none' ? ' · ' + formatRepeat(event.repeat) : '' }}
                        </small>
                        @if (event.notes) {
                          <span class="agenda-note">{{ event.notes }}</span>
                        }
                      </span>
                    </button>
                  }
                }
              </article>
            } @empty {
              <div class="empty-agenda">
                <p>
                  {{
                    store.searchQuery().trim()
                      ? 'No matching events in ' + store.monthLabel() + '.'
                      : 'Nothing scheduled in ' + store.monthLabel() + '.'
                  }}
                </p>
                @if (store.searchQuery().trim()) {
                  <button class="secondary-button" type="button" (click)="store.setSearchQuery('')">
                    Clear search
                  </button>
                } @else {
                  <button
                    class="primary-button"
                    type="button"
                    (click)="newEvent.emit({ date: store.selectedDate() })"
                  >
                    Add event
                  </button>
                }
              </div>
            }
          </section>
        }

        <aside class="side-panel">
          <section class="panel-surface selected-day-card">
            <h2 class="panel-heading">{{ store.selectedDateLabel() }}</h2>
            <div class="selected-day-events">
              @for (event of store.selectedEvents(); track event.occurrenceKey) {
                @if (event.isHoliday || event.sourcePlanDate) {
                  <div
                    class="agenda-event"
                    [style.--category-color]="store.categoryById(event.categoryId).color"
                  >
                    <span class="agenda-time">{{ formatEventTime(event) }}</span>
                    <span class="agenda-description">
                      <strong>{{ event.title }}</strong>
                      <small>
                        {{ event.isHoliday ? 'Portugal holiday' : store.categoryById(event.categoryId).name }}
                        {{ event.sourcePlanDate ? ' · From planner' : '' }}
                      </small>
                    </span>
                  </div>
                } @else {
                  <button
                    class="agenda-event"
                    type="button"
                    [style.--category-color]="store.categoryById(event.categoryId).color"
                    (click)="editEvent.emit(event)"
                    [attr.aria-label]="'Edit ' + event.title"
                  >
                    <span class="agenda-time">{{ formatEventTime(event) }}</span>
                    <span class="agenda-description">
                      <strong>{{ event.title }}</strong>
                      <small>
                        {{ store.categoryById(event.categoryId).name }}
                        {{ event.repeat !== 'none' ? ' · ' + formatRepeat(event.repeat) : '' }}
                      </small>
                      @if (event.notes) {
                        <span class="agenda-note">{{ event.notes }}</span>
                      }
                    </span>
                  </button>
                }
              } @empty {
                <p class="empty-day">Open day. No events scheduled.</p>
              }
            </div>
            <button
              class="add-day-button"
              type="button"
              (click)="newEvent.emit({ date: store.selectedDate() })"
            >
              <span>＋</span> Add event to this day
            </button>
          </section>

          <section class="panel-surface calendar-list-card">
            <div class="list-heading">
              <h2 class="panel-heading">Calendars</h2>
              <button class="text-button" type="button" (click)="openCategories.emit()">Manage</button>
            </div>
            <div class="calendar-categories">
              @for (category of store.categories(); track category.id) {
                <label
                  class="calendar-category"
                  [style.--category-color]="category.color"
                  [class.is-hidden]="!store.isCategoryVisible(category.id)"
                >
                  <input
                    type="checkbox"
                    [ngModel]="store.isCategoryVisible(category.id)"
                    (ngModelChange)="store.toggleCategoryVisibility(category.id, $event)"
                    [name]="'visibility-' + category.id"
                    [attr.aria-label]="'Show ' + category.name"
                  />
                  <span>{{ category.name }}</span>
                </label>
              }
            </div>
          </section>
        </aside>
      </div>
    </section>
  `,
})
export class CalendarViewComponent {
  protected readonly store = inject(PlannerStoreService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  protected readonly hourHeight = WEEK_HOUR_HEIGHT;

  private readonly nowMinutes = signal(this.currentMinutesOfDay());
  protected readonly fullDayOverride = signal<boolean | null>(null);
  protected readonly searchFocused = signal(false);
  protected readonly draggingEvent = signal<CalendarEventOccurrence | null>(null);
  protected readonly dropTargetKey = signal<string | null>(null);
  private swipeStartX = 0;
  private swipeStartY = 0;

  readonly newEvent = output<{ date: string; start?: string }>();
  readonly editEvent = output<CalendarEvent | CalendarEventOccurrence>();
  readonly openCategories = output<void>();

  protected readonly hasOffHoursWeekEvent = computed(() => {
    for (const cell of this.store.weekCells()) {
      for (const ev of this.store.eventsForDate(cell.date)) {
        if (ev.allDay || !ev.displayStart) continue;
        const startMin = timeToMinutes(ev.displayStart);
        const endMin = startMin + ev.displayDuration;
        if (startMin < WEEK_DEFAULT_START_HOUR * 60 || endMin > WEEK_DEFAULT_END_HOUR * 60) {
          return true;
        }
      }
    }
    return false;
  });

  protected readonly effectiveFullDay = computed(
    () => this.fullDayOverride() ?? this.hasOffHoursWeekEvent(),
  );

  protected readonly visibleStartHour = computed(() =>
    this.effectiveFullDay() ? 0 : WEEK_DEFAULT_START_HOUR,
  );

  protected readonly visibleEndHour = computed(() =>
    this.effectiveFullDay() ? 24 : WEEK_DEFAULT_END_HOUR,
  );

  protected readonly visibleHours = computed(() => {
    const start = this.visibleStartHour();
    const end = this.visibleEndHour();
    return Array.from({ length: end - start }, (_, index) => start + index);
  });

  protected readonly visibleTimelineHeight = computed(
    () => this.visibleHours().length * this.hourHeight,
  );

  protected readonly showNowLine = computed(() => {
    const minutes = this.nowMinutes();
    return (
      minutes >= this.visibleStartHour() * 60 && minutes <= this.visibleEndHour() * 60
    );
  });

  protected readonly nowLineTopPx = computed(
    () => ((this.nowMinutes() - this.visibleStartHour() * 60) / 60) * this.hourHeight,
  );

  protected readonly weekColumns = computed<WeekColumnViewModel[]>(() => {
    const todayKey = localDateKey(new Date());
    const selected = this.store.selectedDate();
    const startHour = this.visibleStartHour();
    const endHour = this.visibleEndHour();
    return this.store.weekCells().map((cell, index) => {
      const dayEvents = this.store.eventsForDate(cell.date);
      const allDayEvents = dayEvents.filter((event) => event.allDay);
      const timedEvents = layoutDayTimedEvents(dayEvents, this.hourHeight, startHour, endHour);
      return {
        date: cell.date,
        day: cell.day,
        weekday: this.weekdays[index] ?? '',
        isToday: cell.date === todayKey,
        isWeekend: isWeekendDate(cell.date),
        isSelected: cell.date === selected,
        ariaLabel: this.dateLabel(cell.date),
        allDayEvents,
        timedEvents,
      };
    });
  });

  protected readonly weekHasAllDayEvents = computed(() =>
    this.weekColumns().some((col) => col.allDayEvents.length > 0),
  );

  constructor() {
    if (typeof window !== 'undefined') {
      const interval = window.setInterval(() => {
        this.nowMinutes.set(this.currentMinutesOfDay());
      }, 60_000);
      this.destroyRef.onDestroy(() => window.clearInterval(interval));
    }
  }

  protected toggleFullDayHours(): void {
    this.fullDayOverride.set(!this.effectiveFullDay());
  }

  protected isToday(date: string): boolean {
    return date === localDateKey(new Date());
  }

  protected isWeekend(date: string): boolean {
    return isWeekendDate(date);
  }

  protected dateLabel(date: string): string {
    const parsed = parseDate(date);
    return parsed ? LONG_DATE_FORMAT.format(parsed) : '';
  }

  protected formatHourLabel(hour: number): string {
    return `${pad(hour)}:00`;
  }

  protected formatEventTime(event: CalendarEventOccurrence): string {
    return event.allDay
      ? 'All day'
      : `${event.displayStart}–${formatTimeEnd(event.displayStart, event.displayDuration)}`;
  }

  protected formatRepeat(rule: RepeatRule): string {
    const labels: Record<RepeatRule, string> = {
      none: '',
      daily: 'Daily',
      weekly: 'Weekly',
      monthly: 'Monthly',
      yearly: 'Yearly',
    };
    return labels[rule];
  }

  protected onSearchInput(query: string): void {
    this.store.setSearchQuery(query);
    this.searchFocused.set(true);
  }

  protected clearSearch(): void {
    this.store.setSearchQuery('');
    this.searchFocused.set(false);
  }

  protected jumpToSearchResult(result: GlobalSearchResult): void {
    this.store.selectDate(result.date);
    this.searchFocused.set(false);
    this.store.setSearchQuery('');
    if (result.event && !result.isHoliday && !result.event.sourcePlanDate) {
      this.editEvent.emit(result.event);
    }
  }

  protected formatShortDate(date: string): string {
    const parsed = parseDate(date);
    return parsed ? SHORT_DATE_FORMAT.format(parsed) : date;
  }

  protected onEventDragStart(event: DragEvent, occ: CalendarEventOccurrence): void {
    if (occ.isHoliday || occ.sourcePlanDate) return;
    this.draggingEvent.set(occ);
    event.dataTransfer?.setData('text/plain', occ.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  protected onEventDragEnd(): void {
    this.draggingEvent.set(null);
    this.dropTargetKey.set(null);
  }

  protected onSlotDragOver(event: DragEvent, date: string, hour: number): void {
    if (!this.draggingEvent()) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dropTargetKey.set(`${date}::${hour}`);
  }

  protected onSlotDragLeave(date: string, hour: number): void {
    if (this.dropTargetKey() === `${date}::${hour}`) {
      this.dropTargetKey.set(null);
    }
  }

  protected onSlotDrop(event: DragEvent, date: string, hour: number): void {
    event.preventDefault();
    const dragged = this.draggingEvent();
    this.draggingEvent.set(null);
    this.dropTargetKey.set(null);
    if (!dragged) return;
    this.store.moveEventOccurrence(dragged, date, this.formatHourLabel(hour));
  }

  protected onSwipeStart(event: TouchEvent): void {
    if (event.touches.length !== 1) return;
    this.swipeStartX = event.touches[0].clientX;
    this.swipeStartY = event.touches[0].clientY;
  }

  protected onSwipeEnd(event: TouchEvent, view: 'month' | 'week'): void {
    if (event.changedTouches.length !== 1) return;
    const dx = event.changedTouches[0].clientX - this.swipeStartX;
    const dy = event.changedTouches[0].clientY - this.swipeStartY;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

    const direction = dx < 0 ? 1 : -1;
    if (view === 'week' && typeof window !== 'undefined' && window.innerWidth <= 740) {
      const current = parseDate(this.store.selectedDate());
      if (current) {
        this.store.selectDate(dateKeyOffset(current, direction));
      }
      return;
    }

    if (direction > 0) {
      this.store.nextPeriod();
    } else {
      this.store.previousPeriod();
    }
  }

  protected onChipClick(mouseEvent: MouseEvent, event: CalendarEvent | CalendarEventOccurrence): void {
    mouseEvent.stopPropagation();
    if (event.isHoliday || event.sourcePlanDate) return;
    this.editEvent.emit(event);
  }

  protected onHourSlotClick(date: string, hour: number): void {
    this.store.selectDate(date);
    this.newEvent.emit({ date, start: `${pad(hour)}:00` });
  }

  private currentMinutesOfDay(): number {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}
