import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CalendarEvent,
  DURATION_OPTIONS,
  EventConflict,
  RepeatRule,
} from '../../core/models/calendar.models';
import { PlannerStoreService } from '../../core/services/planner-store.service';
import { SHORT_DATE_FORMAT, localDateKey, parseDate } from '../../core/utils/date.utils';
import { handleDialogBackdropClick } from '../../core/utils/dialog.utils';
import { findConflictingEvents } from '../../core/utils/recurrence.utils';

@Component({
  selector: 'app-event-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="app-dialog"
      [attr.closedby]="'any'"
      aria-labelledby="event-dialog-title"
      (close)="onNativeClose()"
      (click)="onBackdropClick($event)"
    >
      <form class="dialog-body dialog-form" (ngSubmit)="save()">
        <div class="dialog-heading">
          <h2 id="event-dialog-title">{{ draftId() ? 'Edit event' : 'New event' }}</h2>
          <button class="icon-button" type="button" aria-label="Close" (click)="close()">×</button>
        </div>

        <div class="dialog-scroll">
          <label class="form-field">
            Title
            <input
              type="text"
              name="eventTitle"
              maxlength="80"
              placeholder="Team sync, dentist, flight…"
              required
              [ngModel]="title()"
              (ngModelChange)="title.set($event)"
            />
          </label>

          <div class="form-row">
            <label class="form-field">
              Date
              <input
                type="date"
                name="eventDate"
                required
                [ngModel]="date()"
                (ngModelChange)="onDateChange($event)"
              />
            </label>
            <label class="form-field">
              Calendar
              <select
                name="eventCategory"
                required
                [ngModel]="categoryId()"
                (ngModelChange)="categoryId.set($event)"
              >
                @for (category of store.categories(); track category.id) {
                  @if (category.id !== 'holiday') {
                    <option [value]="category.id">{{ category.name }}</option>
                  }
                }
              </select>
            </label>
          </div>

          <label class="all-day-toggle">
            <input
              type="checkbox"
              name="allDay"
              [ngModel]="allDay()"
              (ngModelChange)="allDay.set($event)"
            />
            <span>All day</span>
          </label>

          @if (!allDay()) {
            <div class="form-row">
              <label class="form-field">
                Starts
                <input
                  type="time"
                  name="eventStart"
                  required
                  [ngModel]="start()"
                  (ngModelChange)="start.set($event)"
                />
              </label>
              <label class="form-field">
                Duration
                <select
                  name="eventDuration"
                  [ngModel]="durationChoice()"
                  (ngModelChange)="durationChoice.set($event)"
                >
                  @for (duration of durationOptions; track duration) {
                    <option [value]="'' + duration">{{ durationLabel(duration) }}</option>
                  }
                  <option value="custom">Custom…</option>
                </select>
              </label>
            </div>

            @if (durationChoice() === 'custom') {
              <label class="form-field">
                Duration in minutes
                <input
                  type="number"
                  name="customDuration"
                  min="1"
                  max="1440"
                  inputmode="numeric"
                  placeholder="45"
                  required
                  [ngModel]="customDuration()"
                  (ngModelChange)="customDuration.set($event)"
                />
              </label>
            }
          }

          <div class="form-row" [class.single-col]="repeat() === 'none'">
            <label class="form-field">
              Repeat
              <select
                name="eventRepeat"
                [ngModel]="repeat()"
                (ngModelChange)="repeat.set($event)"
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
                <option value="yearly">Every year</option>
              </select>
            </label>

            @if (repeat() !== 'none') {
              <label class="form-field">
                Repeat until (optional)
                <input
                  type="date"
                  name="repeatUntil"
                  [min]="date()"
                  [ngModel]="repeatUntil()"
                  (ngModelChange)="repeatUntil.set($event)"
                />
              </label>
            }
          </div>

          <label class="form-field">
            Notes
            <textarea
              name="eventNotes"
              maxlength="500"
              rows="2"
              placeholder="Location, link, or reminder"
              [ngModel]="notes()"
              (ngModelChange)="notes.set($event)"
            ></textarea>
          </label>

          @if (conflicts().length) {
            <div class="conflict-warning" role="status">
              <strong>Schedule conflict</strong>
              <span>
                Overlaps with {{ conflictSummary() }}. You can still save it.
              </span>
            </div>
          }

          @if (formError()) {
            <p class="form-error" role="alert">{{ formError() }}</p>
          }
        </div>

        <div class="dialog-actions">
          @if (draftId()) {
            <button class="delete-button" type="button" (click)="remove()">Delete</button>
          }
          <span></span>
          <button class="secondary-button" type="button" (click)="close()">Cancel</button>
          <button class="primary-button" type="submit">
            {{ draftId() ? 'Save changes' : 'Add event' }}
          </button>
        </div>
      </form>
    </dialog>
  `,
})
export class EventDialogComponent {
  protected readonly store = inject(PlannerStoreService);
  protected readonly durationOptions = DURATION_OPTIONS;

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');

  protected readonly isOpen = signal(false);
  protected readonly draftId = signal('');
  protected readonly title = signal('');
  protected readonly date = signal(localDateKey(new Date()));
  protected readonly categoryId = signal('personal');
  protected readonly allDay = signal(false);
  protected readonly start = signal('09:00');
  protected readonly durationChoice = signal('60');
  protected readonly customDuration = signal('');
  protected readonly notes = signal('');
  protected readonly repeat = signal<RepeatRule>('none');
  protected readonly repeatUntil = signal('');
  protected readonly formError = signal('');

  protected readonly conflicts = computed<EventConflict[]>(() => {
    if (!this.isOpen()) return [];
    const cleanTitle = this.title().trim();
    const dateVal = this.date();
    if (!cleanTitle || !parseDate(dateVal)) return [];

    const duration =
      this.durationChoice() === 'custom'
        ? Number(this.customDuration())
        : Number(this.durationChoice());
    if (
      !this.allDay() &&
      (!/^([01]\d|2[0-3]):[0-5]\d$/.test(this.start()) ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 1440)
    ) {
      return [];
    }

    const draft: CalendarEvent = {
      id: this.draftId() || '__draft__',
      title: cleanTitle,
      date: dateVal,
      categoryId: this.categoryId(),
      allDay: this.allDay(),
      start: this.allDay() ? '' : this.start(),
      duration: this.allDay() ? 0 : duration,
      notes: '',
      repeat: this.repeat(),
      repeatUntil: this.repeat() !== 'none' && this.repeatUntil() ? this.repeatUntil() : null,
    };

    return findConflictingEvents(draft, this.store.events(), this.draftId() || undefined);
  });

  protected readonly conflictSummary = computed(() =>
    this.conflicts()
      .map((item) => {
        const parsed = parseDate(item.date);
        const datePart =
          parsed && item.date !== this.date() ? ` (${SHORT_DATE_FORMAT.format(parsed)})` : '';
        return `${item.title}${datePart}`;
      })
      .join(', '),
  );

  openNew(date = this.store.selectedDate(), startTime = '09:00'): void {
    const defaultCategory =
      this.store
        .categories()
        .find((category) => !['holiday', 'vacation', 'closure'].includes(category.id))?.id ??
      'personal';
    this.draftId.set('');
    this.title.set('');
    this.date.set(date);
    this.categoryId.set(defaultCategory);
    this.allDay.set(false);
    this.start.set(/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ? startTime : '09:00');
    this.durationChoice.set('60');
    this.customDuration.set('');
    this.notes.set('');
    this.repeat.set('none');
    this.repeatUntil.set('');
    this.formError.set('');
    this.isOpen.set(true);
    queueMicrotask(() => this.dialogEl()?.nativeElement.showModal());
  }

  openEdit(event: CalendarEvent): void {
    if (event.isHoliday || event.sourcePlanDate) return;
    const knownDuration = (DURATION_OPTIONS as readonly number[]).includes(event.duration);
    this.draftId.set(event.id);
    this.title.set(event.title);
    this.date.set(event.date);
    this.categoryId.set(event.categoryId);
    this.allDay.set(event.allDay);
    this.start.set(event.start || '09:00');
    this.durationChoice.set(knownDuration ? String(event.duration) : 'custom');
    this.customDuration.set(knownDuration ? '' : String(event.duration));
    this.notes.set(event.notes);
    this.repeat.set(event.repeat);
    this.repeatUntil.set(event.repeatUntil ?? '');
    this.formError.set('');
    this.isOpen.set(true);
    queueMicrotask(() => this.dialogEl()?.nativeElement.showModal());
  }

  protected onDateChange(nextDate: string): void {
    this.date.set(nextDate);
    if (this.repeatUntil() && nextDate && this.repeatUntil() < nextDate) {
      this.repeatUntil.set('');
    }
  }

  protected durationLabel(duration: number): string {
    if (duration < 60 || duration % 60 !== 0) return `${duration} minutes`;
    const hours = duration / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }

  protected save(): void {
    const cleanTitle = this.title().trim();
    const dateVal = this.date();
    const catId = this.categoryId();
    const duration =
      this.durationChoice() === 'custom'
        ? Number(this.customDuration())
        : Number(this.durationChoice());

    if (
      !cleanTitle ||
      !parseDate(dateVal) ||
      !this.store.categories().some((category) => category.id === catId)
    ) {
      this.formError.set('Enter a title, a valid date and a calendar.');
      return;
    }

    if (
      !this.allDay() &&
      (!/^([01]\d|2[0-3]):[0-5]\d$/.test(this.start()) ||
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 1440)
    ) {
      this.formError.set('Enter a start time and a valid duration (1–1440 minutes).');
      return;
    }

    if (
      this.repeat() !== 'none' &&
      this.repeatUntil() &&
      (!parseDate(this.repeatUntil()) || this.repeatUntil() < dateVal)
    ) {
      this.formError.set('Choose a repeat-until date on or after the event date.');
      return;
    }

    const existing = this.store.events().find((e) => e.id === this.draftId());
    this.store.saveEvent({
      id: this.draftId() || crypto.randomUUID(),
      title: cleanTitle,
      date: dateVal,
      categoryId: catId,
      allDay: this.allDay(),
      start: this.allDay() ? '' : this.start(),
      duration: this.allDay() ? 0 : duration,
      notes: this.notes().trim(),
      repeat: this.repeat(),
      repeatUntil: this.repeat() !== 'none' && this.repeatUntil() ? this.repeatUntil() : null,
      sourcePlanDate: existing?.sourcePlanDate ?? null,
      createdAt: existing?.createdAt,
    });
    this.close();
  }

  protected remove(): void {
    if (this.draftId()) {
      this.store.deleteEvent(this.draftId());
    }
    this.close();
  }

  protected close(): void {
    this.dialogEl()?.nativeElement.close();
    this.isOpen.set(false);
  }

  protected onNativeClose(): void {
    this.isOpen.set(false);
  }

  protected onBackdropClick(event: MouseEvent): void {
    handleDialogBackdropClick(this.dialogEl()?.nativeElement, event, () => {
      this.isOpen.set(false);
    });
  }
}
