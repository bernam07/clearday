import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  PLAN_TYPE_LABELS,
  PlanType,
  PlannedDay,
} from '../../core/models/calendar.models';
import { PlannerStoreService } from '../../core/services/planner-store.service';
import { SHORT_DATE_FORMAT, parseDate } from '../../core/utils/date.utils';
import {
  exportOutOfOfficeIcs,
  exportPartnerDatesJson,
  parsePartnerDatesJson,
} from '../../core/utils/export.utils';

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
            Click weekdays to schedule time off, or hold Shift to pick a range. Approved vacation days (including half-days) and office closures sync automatically to your calendar.
          </p>
        </div>
        <div class="vacation-intro-actions">
          <button
            class="secondary-button print-hide"
            type="button"
            (click)="toggleToolsDrawer()"
          >
            {{ showTools() ? 'Hide HR & Tools' : 'HR Kit & Scenarios' }}
          </button>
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
            <div class="ledger-controls-group">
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
              <label class="ledger-limit-control" for="carryover-allowance" title="Carried over from previous year (use by 30 Apr)">
                <span>Carry</span>
                <input
                  id="carryover-allowance"
                  #carryoverInput
                  type="number"
                  min="0"
                  max="30"
                  step="1"
                  [value]="store.carryoverAllowance()"
                  (change)="store.setCarryoverAllowance(carryoverInput.value)"
                />
              </label>
            </div>
          </div>
          <div class="summary-value">
            <span>{{ formatDays(store.vacationUsed()) }}</span>
            <span class="summary-divider">/</span>
            <span>{{ store.totalVacationAllowance() }}</span>
          </div>
          <div class="summary-foot">
            <span [class.negative-balance]="store.vacationRemaining() < 0">
              {{ formatDays(store.vacationRemaining()) }}
            </span>
            remaining
          </div>
          <div class="ledger-badges">
            @if (store.carryoverRemaining() > 0) {
              <span class="ledger-badge is-warning">
                {{ formatDays(store.carryoverRemaining()) }} carried over · use by 30 Apr
              </span>
            }
            <span
              class="ledger-badge"
              [class.is-ok]="store.hasTenDayStretch()"
              title="Portuguese Labour Code Art. 241: minimum 10 consecutive workdays block"
            >
              {{ store.hasTenDayStretch() ? '✓ 10-workday stretch met' : '○ No 10-workday stretch yet' }}
            </span>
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
            <button class="text-button print-hide" type="button" (click)="openSettings.emit()">
              Configure
            </button>
          </div>
          <div class="summary-value">
            <span>{{ store.holidayCount() }}</span>
          </div>
          <div class="summary-foot">
            National{{ store.includeCarnival() ? ' + Carnival' : '' }}{{ store.includeAzores() ? ' + Azores' : '' }}{{ store.includeMadeira() ? ' + Madeira' : '' }}{{ store.municipalHoliday() ? ' + local' : '' }}
          </div>
          @if (store.showSchoolBreaks()) {
            <div class="ledger-badges">
              <span class="ledger-badge">School breaks highlighted</span>
            </div>
          }
        </article>
      </section>

      @if (showTools()) {
        <section class="panel-surface planner-tools-drawer print-hide" aria-label="HR kit, scenarios and partner overlay">
          <div class="tools-grid">
            <div class="tools-block">
              <h3>Manager &amp; HR Kit</h3>
              <p class="tools-hint">Ready-to-paste requests, Out-of-Office messages, OOO calendar block, and printable map.</p>
              <div class="tools-actions">
                <button class="secondary-button" type="button" (click)="copyManagerRequest('pt')">
                  Copy request (PT)
                </button>
                <button class="secondary-button" type="button" (click)="copyManagerRequest('en')">
                  Copy request (EN)
                </button>
                <button class="secondary-button" type="button" (click)="copyOoo('pt')">
                  Copy OOO (PT)
                </button>
                <button class="secondary-button" type="button" (click)="copyOoo('en')">
                  Copy OOO (EN)
                </button>
                <button class="secondary-button" type="button" (click)="exportOoo()">
                  Export OOO (.ics)
                </button>
                <button class="secondary-button" type="button" (click)="printPlanner()">
                  Print / PDF
                </button>
              </div>
            </div>

            <div class="tools-block">
              <h3>What-If Scenarios ({{ store.vacationYear() }})</h3>
              <div class="scenario-save-row">
                <input
                  type="text"
                  maxlength="28"
                  placeholder="Plan B: Summer + bridges…"
                  [ngModel]="scenarioName()"
                  (ngModelChange)="scenarioName.set($event)"
                  aria-label="Scenario name"
                />
                <button class="secondary-button" type="button" (click)="saveScenario()">
                  Save snapshot
                </button>
              </div>
              @if (store.scenariosForActiveYear().length) {
                <div class="scenario-list">
                  @for (sc of store.scenariosForActiveYear(); track sc.id) {
                    <div class="scenario-chip">
                      <button
                        type="button"
                        class="scenario-load"
                        (click)="store.loadScenario(sc.id)"
                        [title]="'Load ' + sc.name"
                      >
                        <strong>{{ sc.name }}</strong>
                        <small>{{ scenarioDayCount(sc.plan) }}d</small>
                      </button>
                      <button
                        type="button"
                        class="scenario-delete"
                        aria-label="Delete scenario"
                        (click)="store.deleteScenario(sc.id)"
                      >
                        ×
                      </button>
                    </div>
                  }
                </div>
              } @else {
                <p class="tools-hint">Save a snapshot of your current plan to compare alternatives.</p>
              }
            </div>

            <div class="tools-block">
              <h3>Partner / Team Overlay</h3>
              <p class="tools-hint">Compare vacation dates privately (only dates are shared — zero notes or personal events).</p>
              <div class="tools-actions">
                <button class="secondary-button" type="button" (click)="shareDates()">
                  Share my dates (.json)
                </button>
                <button class="secondary-button" type="button" (click)="triggerOverlayImport()">
                  Overlay partner (.json)
                </button>
                @if (store.partnerOverlay()) {
                  <button class="text-button" type="button" (click)="store.clearPartnerOverlay()">
                    Clear overlay
                  </button>
                }
              </div>
              <input
                #overlayInput
                type="file"
                accept="application/json,.json"
                hidden
                (change)="onOverlayFileSelected($event)"
              />
            </div>
          </div>
        </section>
      }

      <div class="vacation-layout">
        <div class="panel-surface calendar-panel">
          <div class="calendar-heading">
            <div class="calendar-heading-main">
              <h2>{{ store.vacationYear() }} calendar</h2>
              <div class="mode-buttons inline-mode-buttons print-hide" role="group" aria-label="Day type to schedule">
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
                  <i class="legend-dot closure-dot"></i> Closure
                </button>
                <select
                  class="extra-mode-select"
                  aria-label="Additional non-deductible layers"
                  [ngModel]="isExtraMode() ? store.planMode() : ''"
                  (ngModelChange)="onExtraModeSelect($event)"
                >
                  <option value="">More layers…</option>
                  <option value="remote">Remote / Workation</option>
                  <option value="training">Training / Exams</option>
                  <option value="travel">Work trip</option>
                  <option value="leave">Other leave</option>
                </select>
              </div>

              @if (store.planMode() === 'vacation') {
                <div class="portion-switcher print-hide" role="group" aria-label="Vacation day length">
                  <button
                    type="button"
                    [class.is-active]="store.planPortion() === 'full'"
                    (click)="store.choosePlanPortion('full')"
                  >
                    Full
                  </button>
                  <button
                    type="button"
                    [class.is-active]="store.planPortion() === 'am'"
                    (click)="store.choosePlanPortion('am')"
                  >
                    AM · 0.5
                  </button>
                  <button
                    type="button"
                    [class.is-active]="store.planPortion() === 'pm'"
                    (click)="store.choosePlanPortion('pm')"
                  >
                    PM · 0.5
                  </button>
                </div>
              }
            </div>

            <div class="legend" aria-label="Legend">
              <span><i class="legend-dot vacation-dot"></i> Vacation</span>
              <span><i class="legend-dot closure-dot"></i> Closure</span>
              <span><i class="legend-dot holiday-dot"></i> Holiday</span>
              <span><i class="legend-dot requested-dot"></i> Requested</span>
              <span><i class="legend-dot approved-dot"></i> Approved</span>
              @if (store.showSchoolBreaks()) {
                <span><i class="legend-dot school-dot"></i> School break</span>
              }
              @if (store.partnerOverlay()) {
                <span><i class="legend-dot partner-dot"></i> Partner</span>
              }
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
                        [title]="cellTooltip(cell)"
                        [class.weekend]="cell.weekend"
                        [class.holiday]="!!cell.holidayName"
                        [class.school-break]="cell.isSchoolBreak"
                        [class.partner-off]="cell.isPartnerOff"
                        [class.vacation]="cell.entry?.type === 'vacation'"
                        [class.closure]="cell.entry?.type === 'closure'"
                        [class.remote]="cell.entry?.type === 'remote'"
                        [class.training]="cell.entry?.type === 'training'"
                        [class.travel]="cell.entry?.type === 'travel'"
                        [class.leave]="cell.entry?.type === 'leave'"
                        [class.half-am]="cell.entry?.type === 'vacation' && cell.entry?.portion === 'am'"
                        [class.half-pm]="cell.entry?.type === 'vacation' && cell.entry?.portion === 'pm'"
                        [class.requested]="cell.entry?.type === 'vacation' && !cell.entry?.approved && cell.entry?.status === 'requested'"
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
            <section class="bridge-suggestions print-hide" aria-labelledby="bridge-title">
              <h3 id="bridge-title">Smart stretch &amp; long-weekend optimizer</h3>
              <div class="bridge-list">
                @for (suggestion of store.bridgeSuggestions(); track suggestion.leaveDates.join(',')) {
                  <button
                    class="bridge-suggestion"
                    [class.is-combo]="suggestion.isMultiHoliday"
                    type="button"
                    (click)="store.applyBridgeSuggestion(suggestion.leaveDates)"
                  >
                    <span class="bridge-days">
                      {{ suggestion.daysOff }}d · {{ suggestion.ratio }}×
                    </span>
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
          @if (store.partnerOverlay(); as overlay) {
            <div class="partner-banner">
              <div class="partner-banner-head">
                <strong>{{ overlay.label }}</strong>
                <button class="text-button" type="button" (click)="store.clearPartnerOverlay()">
                  Remove
                </button>
              </div>
              <small>
                {{ store.sharedPartnerOverlapDates().length }} shared time-off
                {{ store.sharedPartnerOverlapDates().length === 1 ? 'day' : 'days' }} in
                {{ store.vacationYear() }}
              </small>
            </div>
          }

          @if (store.vacationWorkConflicts().length) {
            <div class="work-conflicts-card" role="status">
              <strong>Calendar conflicts ({{ store.vacationWorkConflicts().length }})</strong>
              <ul class="conflict-list">
                @for (conflict of store.vacationWorkConflicts(); track conflict.date + conflict.eventId) {
                  <li>
                    <button
                      type="button"
                      class="conflict-jump"
                      (click)="jumpToCalendarDate(conflict.date)"
                    >
                      <span>{{ formatShortDate(conflict.date) }}</span>
                      <strong>{{ conflict.title }}</strong>
                    </button>
                  </li>
                }
              </ul>
            </div>
          }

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
                        {{ planTypeLabel(block.type) }} · {{ formatDays(block.workdays) }}
                        {{ block.workdays === 1 ? 'day' : 'days' }}
                        @if (block.type === 'vacation' || block.type === 'closure') {
                          for <strong>{{ block.totalDaysOff }} days off</strong>
                        }
                      </span>
                    </div>
                    @if (block.type === 'vacation' && !block.allApproved) {
                      <div class="block-actions print-hide">
                        @if (!block.allRequested) {
                          <button
                            class="text-button"
                            type="button"
                            (click)="store.markDatesRequested(block.dates)"
                          >
                            Request
                          </button>
                        }
                        <button
                          class="text-button block-approve"
                          type="button"
                          (click)="store.approveDates(block.dates)"
                        >
                          Approve
                        </button>
                      </div>
                    }
                  </li>
                }
              </ul>
            </div>
          }

          <div class="selection-section" [class.is-first]="!store.plannedBlocks().length">
            <div class="selection-heading">
              <span class="field-title">Scheduled days</span>
              <div class="selection-actions print-hide">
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
                      <i class="legend-dot" [class]="entry.type + '-dot'"></i>
                      <span class="planned-date-text">{{ formatShortDate(entry.date) }}</span>
                      @if (entry.type === 'vacation' && entry.portion && entry.portion !== 'full') {
                        <span class="portion-pill">{{ entry.portion.toUpperCase() }}</span>
                      }
                      @if (entry.type !== 'vacation' && entry.type !== 'closure') {
                        <span class="layer-pill">{{ planTypeLabel(entry.type) }}</span>
                      }
                      @if (entry.note && editingNoteDate() !== entry.date) {
                        <span class="planned-note-badge" [title]="entry.note">{{ entry.note }}</span>
                      }
                    </span>

                    <button
                      class="note-toggle-button print-hide"
                      type="button"
                      [class.has-note]="!!entry.note"
                      [attr.aria-label]="'Edit note for ' + formatShortDate(entry.date)"
                      [title]="entry.note ? 'Edit note' : 'Add note'"
                      (click)="toggleNoteEditor(entry.date)"
                    >
                      ✎
                    </button>

                    @if (entry.type === 'vacation') {
                      @if (!entry.approved) {
                        <button
                          class="request-chip-button print-hide"
                          type="button"
                          [class.is-requested]="entry.status === 'requested'"
                          [title]="entry.status === 'requested' ? 'Marked as requested to HR/Manager' : 'Mark as requested'"
                          (click)="toggleRequested(entry)"
                        >
                          {{ entry.status === 'requested' ? 'Req' : 'Ask' }}
                        </button>
                      }
                      <button
                        class="approval-button print-hide"
                        type="button"
                        [class.is-approved]="entry.approved"
                        [attr.aria-pressed]="entry.approved"
                        (click)="store.toggleApproval(entry.date)"
                      >
                        {{ entry.approved ? 'Approved' : 'Approve' }}
                      </button>
                    }

                    <button
                      class="remove-day print-hide"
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
            class="reset-button print-hide"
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
  protected readonly showTools = signal(false);
  protected readonly scenarioName = signal('');

  private readonly overlayInput = viewChild<ElementRef<HTMLInputElement>>('overlayInput');

  readonly openSettings = output<void>();

  protected isExtraMode(): boolean {
    return !['vacation', 'closure'].includes(this.store.planMode());
  }

  protected onExtraModeSelect(value: string): void {
    if (value === 'remote' || value === 'training' || value === 'travel' || value === 'leave') {
      this.store.choosePlanMode(value);
    }
  }

  protected planTypeLabel(type: PlanType): string {
    return PLAN_TYPE_LABELS[type];
  }

  protected formatDays(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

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

  protected cellTooltip(cell: {
    holidayName: string | null;
    entry: PlannedDay | null;
    isSchoolBreak: boolean;
    isPartnerOff: boolean;
  }): string {
    const parts: string[] = [];
    if (cell.holidayName) parts.push(cell.holidayName);
    if (cell.entry) {
      const label = cell.entry.note || PLAN_TYPE_LABELS[cell.entry.type];
      const portion =
        cell.entry.type === 'vacation' && cell.entry.portion && cell.entry.portion !== 'full'
          ? ` (${cell.entry.portion.toUpperCase()} 0.5d)`
          : '';
      parts.push(`${label}${portion}`);
    }
    if (cell.isSchoolBreak) parts.push('School break');
    if (cell.isPartnerOff) parts.push('Partner off');
    return parts.join(' · ');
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

  protected toggleRequested(entry: PlannedDay): void {
    this.store.setApprovalStatus(
      entry.date,
      entry.status === 'requested' ? 'draft' : 'requested',
    );
  }

  protected toggleToolsDrawer(): void {
    this.showTools.update((v) => !v);
  }

  protected async copyManagerRequest(lang: 'pt' | 'en'): Promise<void> {
    const text = this.store.buildManagerRequestText(lang, true);
    await this.copyToClipboard(text, `Copied ${lang.toUpperCase()} manager request.`);
  }

  protected async copyOoo(lang: 'pt' | 'en'): Promise<void> {
    const text = this.store.buildOutOfOfficeText(lang);
    await this.copyToClipboard(text, `Copied ${lang.toUpperCase()} Out-of-Office message.`);
  }

  protected exportOoo(): void {
    exportOutOfOfficeIcs(Object.values(this.store.plan()), this.store.vacationYear());
    this.store.showNotice(`Exported Out-of-Office ${this.store.vacationYear()} (.ics).`, 'success');
  }

  protected printPlanner(): void {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  }

  protected saveScenario(): void {
    this.store.saveCurrentAsScenario(this.scenarioName());
    this.scenarioName.set('');
  }

  protected scenarioDayCount(plan: Record<string, PlannedDay>): number {
    return Object.keys(plan).length;
  }

  protected shareDates(): void {
    exportPartnerDatesJson(this.store.vacationYear(), this.store.plan());
    this.store.showNotice('Exported shareable dates file (.json, dates only).', 'success');
  }

  protected triggerOverlayImport(): void {
    this.overlayInput()?.nativeElement.click();
  }

  protected async onOverlayFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      this.store.showNotice('Overlay file is too large (max 2 MB).', 'error');
      return;
    }
    const text = await file.text();
    const parsed = parsePartnerDatesJson(text, this.store.vacationYear());
    if (!parsed) {
      this.store.showNotice('No valid vacation dates were found in that file.', 'error');
      return;
    }
    this.store.setPartnerOverlay(parsed);
  }

  protected jumpToCalendarDate(date: string): void {
    this.store.selectDate(date);
    this.store.switchTab('calendar');
  }

  private async copyToClipboard(text: string, successMessage: string): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        this.store.showNotice(successMessage, 'success');
        return;
      }
    } catch {
      // fall through
    }
    this.store.showNotice(text, 'info');
  }
}
