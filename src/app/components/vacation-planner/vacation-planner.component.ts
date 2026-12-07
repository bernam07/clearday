import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PlannerStoreService } from '../../core/services/planner-store.service';
import { SHORT_DATE_FORMAT, parseDate } from '../../core/utils/date.utils';

@Component({
  selector: 'app-vacation-planner',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-view" [attr.aria-label]="store.vacationYear() + ' vacation planner'">
      <div class="vacation-intro">
        <div class="vacation-title-group">
          <h1>Vacation planner {{ store.vacationYear() }}</h1>
          <p class="intro-description">
            Click weekdays to schedule time off, or hold Shift to pick a range. Approved vacation days and office closures appear automatically in your calendar.
          </p>
        </div>
        <div class="vacation-intro-actions">
          <label class="year-picker">
            <span class="sr-only">Planning year</span>
            <select
              [ngModel]="store.vacationYear()"
              (ngModelChange)="store.setVacationYear($event)"
              aria-label="Planning year"
            >
              @for (year of store.vacationYears; track year) {
                <option [value]="year">{{ year }}</option>
              }
            </select>
          </label>
        </div>
      </div>

      <section class="allowance-ledger" aria-label="Allowance summary">
        <article
          class="ledger-cell vacation-summary"
          [class.over-budget]="store.vacationRemaining() < 0"
        >
          <div class="ledger-header">
            <span class="ledger-title">Vacation days</span>
            <label class="ledger-limit-control" for="vacation-allowance">
              <span>Limit</span>
              <input
                id="vacation-allowance"
                #vacationInput
                type="number"
                min="0"
                max="60"
                step="1"
                [value]="store.vacationAllowance()"
                (change)="store.setAllowance('vacation', vacationInput.value)"
              />
            </label>
          </div>
          <div class="summary-value">
            <span>{{ store.vacationUsed() }}</span>
            <span class="summary-divider">/</span>
            <span>{{ store.vacationAllowance() }}</span>
          </div>
          <div class="summary-foot">
            <span [class.negative-balance]="store.vacationRemaining() < 0">
              {{ store.vacationRemaining() }}
            </span>
            remaining
          </div>
          <div class="progress-track">
            <span [style.width.%]="store.vacationProgress()"></span>
          </div>
        </article>

        <article
          class="ledger-cell closure-summary"
          [class.over-budget]="store.closureRemaining() < 0"
        >
          <div class="ledger-header">
            <span class="ledger-title">Office closure</span>
            <label class="ledger-limit-control" for="closure-allowance">
              <span>Limit</span>
              <input
                id="closure-allowance"
                #closureInput
                type="number"
                min="0"
                max="30"
                step="1"
                [value]="store.closureAllowance()"
                (change)="store.setAllowance('closure', closureInput.value)"
              />
            </label>
          </div>
          <div class="summary-value">
            <span>{{ store.closureUsed() }}</span>
            <span class="summary-divider">/</span>
            <span>{{ store.closureAllowance() }}</span>
          </div>
          <div class="summary-foot">
            <span [class.negative-balance]="store.closureRemaining() < 0">
              {{ store.closureRemaining() }}
            </span>
            to schedule
          </div>
          <div class="progress-track">
            <span [style.width.%]="store.closureProgress()"></span>
          </div>
        </article>

        <article class="ledger-cell holiday-summary">
          <div class="ledger-header">
            <span class="ledger-title">Portugal holidays</span>
            <button class="text-button" type="button" (click)="openSettings.emit()">
              Configure
            </button>
          </div>
          <div class="summary-value">
            <span>{{ store.holidayCount() }}</span>
          </div>
          <div class="summary-foot">
            National{{ store.includeCarnival() ? ' + Carnival' : '' }}{{ store.municipalHoliday() ? ' + local' : '' }}
          </div>
        </article>
      </section>

      <div class="vacation-layout">
        <div class="panel-surface calendar-panel">
          <div class="calendar-heading">
            <div class="calendar-heading-main">
              <h2>{{ store.vacationYear() }} calendar</h2>
              <div class="mode-buttons inline-mode-buttons" role="group" aria-label="Day type to schedule">
                <button
                  class="mode-button"
                  type="button"
                  [class.is-active]="store.planMode() === 'vacation'"
                  data-mode="vacation"
                  [attr.aria-pressed]="store.planMode() === 'vacation'"
                  (click)="store.choosePlanMode('vacation')"
                >
                  <i class="legend-dot vacation-dot"></i> Vacation
                </button>
                <button
                  class="mode-button"
                  type="button"
                  [class.is-active]="store.planMode() === 'closure'"
                  data-mode="closure"
                  [attr.aria-pressed]="store.planMode() === 'closure'"
                  (click)="store.choosePlanMode('closure')"
                >
                  <i class="legend-dot closure-dot"></i> Office closure
                </button>
              </div>
            </div>

            <div class="legend" aria-label="Legend">
              <span><i class="legend-dot vacation-dot"></i> Vacation</span>
              <span><i class="legend-dot closure-dot"></i> Closure</span>
              <span><i class="legend-dot holiday-dot"></i> Holiday</span>
              <span><i class="legend-dot approved-dot"></i> Approved</span>
            </div>
          </div>

          <div class="vacation-calendar">
            @for (monthVm of store.vacationCalendarMonths(); track monthVm.month) {
              <section class="vacation-month">
                <h3 class="month-title">{{ monthVm.name }}</h3>
                <div class="vacation-month-days">
                  @for (weekday of weekdays; track $index) {
                    <span class="weekday">{{ weekday }}</span>
                  }
                  @for (cell of monthVm.cells; track cell.outside ? 'sp-' + $index : cell.date) {
                    @if (cell.outside) {
                      <span class="vacation-day-spacer"></span>
                    } @else {
                      <button
                        class="vacation-day"
                        type="button"
                        [disabled]="!cell.canPlan"
                        [attr.data-date]="cell.date"
                        [title]="cell.holidayName || cell.entry?.note || ''"
                        [class.weekend]="cell.weekend"
                        [class.holiday]="!!cell.holidayName"
                        [class.vacation]="cell.entry?.type === 'vacation'"
                        [class.closure]="cell.entry?.type === 'closure'"
                        [class.approved]="cell.entry?.approved"
                        [attr.aria-label]="cell.ariaLabel"
                        (click)="onDayClick($event, cell.date)"
                      >
                        {{ cell.day }}
                      </button>
                    }
                  }
                </div>
              </section>
            }
          </div>

          @if (store.bridgeSuggestions().length) {
            <section class="bridge-suggestions" aria-labelledby="bridge-title">
              <h3 id="bridge-title">Long-weekend ideas</h3>
              <div class="bridge-list">
                @for (suggestion of store.bridgeSuggestions(); track suggestion.leaveDates.join(',')) {
                  <button
                    class="bridge-suggestion"
                    type="button"
                    (click)="store.applyBridgeSuggestion(suggestion.leaveDates)"
                  >
                    <span class="bridge-days">{{ suggestion.daysOff }}d off</span>
                    <span class="bridge-description">
                      <strong>{{ suggestion.holidayName }}</strong>
                      <small>Take {{ formatLeaveDates(suggestion.leaveDates) }}</small>
                    </span>
                    <span class="bridge-plus" aria-hidden="true">+</span>
                  </button>
                }
              </div>
            </section>
          }

          <section class="holiday-list-section" aria-labelledby="holiday-list-title">
            <h3 id="holiday-list-title">Holidays in {{ store.vacationYear() }}</h3>
            <ul class="holiday-list">
              @for (holiday of store.holidayList(); track holiday[0]) {
                <li>
                  <span class="holiday-list-date">{{ formatShortDate(holiday[0]) }}</span>
                  <span>{{ holiday[1] }}</span>
                </li>
              }
            </ul>
          </section>
        </div>

        <aside class="panel-surface settings-panel">
          @if (store.plannedBlocks().length) {
            <div class="blocks-section">
              <span class="field-title">Time-off stretches</span>
              <ul class="planned-blocks">
                @for (block of store.plannedBlocks(); track block.startDate + block.type) {
                  <li>
                    <div class="block-info">
                      <span class="block-dates">
                        {{
                          block.startDate === block.endDate
                            ? formatShortDate(block.startDate)
                            : formatShortDate(block.startDate) + ' – ' + formatShortDate(block.endDate)
                        }}
                      </span>
                      <span class="block-meta">
                        {{ block.workdays }} {{ block.workdays === 1 ? 'workday' : 'workdays' }}
                        for <strong>{{ block.totalDaysOff }} days off</strong>
                      </span>
                    </div>
                    @if (block.type === 'vacation' && !block.allApproved) {
                      <button
                        class="text-button block-approve"
                        type="button"
                        (click)="store.approveDates(block.dates)"
                      >
                        Approve
                      </button>
                    }
                  </li>
                }
              </ul>
            </div>
          }

          <div class="selection-section" [class.is-first]="!store.plannedBlocks().length">
            <div class="selection-heading">
              <span class="field-title">Scheduled days</span>
              <div class="selection-actions">
                @if (store.unapprovedVacationCount() > 0) {
                  <button
                    class="text-button"
                    type="button"
                    (click)="store.approveAllVacations()"
                  >
                    Approve all
                  </button>
                }
                <span class="selection-count">{{ store.plannedEntries().length }}</span>
              </div>
            </div>

            <ul class="planned-days">
              @for (entry of store.plannedEntries(); track entry.date) {
                <li>
                  <div class="planned-row-main">
                    <span class="planned-label">
                      <i
                        class="legend-dot"
                        [class.vacation-dot]="entry.type === 'vacation'"
                        [class.closure-dot]="entry.type === 'closure'"
                      ></i>
                      <span class="planned-date-text">{{ formatShortDate(entry.date) }}</span>
                      @if (entry.note && editingNoteDate() !== entry.date) {
                        <span class="planned-note-badge" [title]="entry.note">{{ entry.note }}</span>
                      }
                    </span>

                    <button
                      class="note-toggle-button"
                      type="button"
                      [class.has-note]="!!entry.note"
                      [attr.aria-label]="'Edit note for ' + formatShortDate(entry.date)"
                      [title]="entry.note ? 'Edit note' : 'Add note'"
                      (click)="toggleNoteEditor(entry.date)"
                    >
                      ✎
                    </button>

                    @if (entry.type === 'vacation') {
                      <button
                        class="approval-button"
                        type="button"
                        [class.is-approved]="entry.approved"
                        [attr.aria-pressed]="entry.approved"
                        (click)="store.toggleApproval(entry.date)"
                      >
                        {{ entry.approved ? 'Approved' : 'Approve' }}
                      </button>
                    }

                    <button
                      class="remove-day"
                      type="button"
                      [attr.aria-label]="'Remove ' + formatShortDate(entry.date)"
                      (click)="store.removePlannedDate(entry.date)"
                    >
                      ×
                    </button>
                  </div>

                  @if (editingNoteDate() === entry.date) {
                    <input
                      class="planned-note-input"
                      type="text"
                      maxlength="120"
                      placeholder="Trip or label (e.g. Algarve)…"
                      [value]="entry.note"
                      (blur)="saveNote(entry.date, $any($event.target).value)"
                      (keydown.enter)="$any($event.target).blur()"
                      (keydown.escape)="editingNoteDate.set(null)"
                      [attr.aria-label]="'Note for ' + formatShortDate(entry.date)"
                    />
                  }
                </li>
              } @empty {
                <li class="empty-plan">Click any weekday on the calendar to start planning.</li>
              }
            </ul>
          </div>

          <button
            class="reset-button"
            type="button"
            (click)="store.requestResetPlanForCurrentYear()"
          >
            Reset {{ store.vacationYear() }} plan
          </button>
        </aside>
      </div>
    </section>
  `,
})
export class VacationPlannerComponent {
  protected readonly store = inject(PlannerStoreService);
  protected readonly weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  protected readonly editingNoteDate = signal<string | null>(null);

  readonly openSettings = output<void>();

  protected formatShortDate(date: string): string {
    const parsed = parseDate(date);
    return parsed ? SHORT_DATE_FORMAT.format(parsed) : date;
  }

  protected formatLeaveDates(dates: string[]): string {
    if (dates.length === 2) {
      const first = parseDate(dates[0]);
      const second = parseDate(dates[1]);
      if (first && second && first.getMonth() === second.getMonth()) {
        return `${first.getDate()} & ${SHORT_DATE_FORMAT.format(second)}`;
      }
      return `${this.formatShortDate(dates[0])} & ${this.formatShortDate(dates[1])}`;
    }
    return dates.map((d) => this.formatShortDate(d)).join(', ');
  }

  protected onDayClick(event: MouseEvent, date: string): void {
    this.store.togglePlannedDate(date, event.shiftKey);
  }

  protected toggleNoteEditor(date: string): void {
    this.editingNoteDate.update((current) => (current === date ? null : date));
  }

  protected saveNote(date: string, value: string): void {
    this.store.updatePlannedDayNote(date, value);
    this.editingNoteDate.set(null);
  }
}
