import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MunicipalHoliday,
  PORTUGAL_MUNICIPAL_PRESETS,
  ThemeMode,
} from '../../core/models/calendar.models';
import { PlannerStoreService } from '../../core/services/planner-store.service';
import { handleDialogBackdropClick } from '../../core/utils/dialog.utils';
import {
  exportBackupJson,
  exportCalendarIcs,
  parseBackupJson,
  parseCalendarIcs,
} from '../../core/utils/export.utils';

@Component({
  selector: 'app-settings-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="app-dialog settings-dialog"
      [attr.closedby]="'any'"
      aria-labelledby="settings-dialog-title"
      (click)="onBackdropClick($event)"
    >
      <div class="dialog-body dialog-form">
        <div class="dialog-heading">
          <div>
            <h2 id="settings-dialog-title">Settings</h2>
            <p class="dialog-subtitle">Appearance, holidays, account and portable backups.</p>
          </div>
          <button class="icon-button" type="button" aria-label="Close settings" (click)="close()">
            ×
          </button>
        </div>

        <div class="dialog-scroll">
          <section class="settings-group" aria-labelledby="settings-theme-heading">
            <h3 id="settings-theme-heading">Appearance</h3>
            <div class="segmented-control" role="radiogroup" aria-labelledby="settings-theme-heading">
              <button
                type="button"
                role="radio"
                [class.is-active]="store.theme() === 'system'"
                [attr.aria-checked]="store.theme() === 'system'"
                (click)="setTheme('system')"
              >
                System ({{ systemSchemeLabel() }})
              </button>
              <button
                type="button"
                role="radio"
                [class.is-active]="store.theme() === 'light'"
                [attr.aria-checked]="store.theme() === 'light'"
                (click)="setTheme('light')"
              >
                Light
              </button>
              <button
                type="button"
                role="radio"
                [class.is-active]="store.theme() === 'dark'"
                [attr.aria-checked]="store.theme() === 'dark'"
                (click)="setTheme('dark')"
              >
                Dark
              </button>
            </div>
          </section>

          <section class="settings-group" aria-labelledby="settings-holidays-heading">
            <h3 id="settings-holidays-heading">Portugal holidays &amp; calendar layers</h3>
            <label class="toggle-row">
              <input
                type="checkbox"
                [ngModel]="store.includeCarnival()"
                (ngModelChange)="store.setIncludeCarnival($event)"
              />
              <span>Include Carnival Tuesday</span>
            </label>
            <label class="toggle-row">
              <input
                type="checkbox"
                [ngModel]="store.includeAzores()"
                (ngModelChange)="store.setIncludeAzores($event)"
              />
              <span>Include Azores Regional Day (Pentecost Monday)</span>
            </label>
            <label class="toggle-row">
              <input
                type="checkbox"
                [ngModel]="store.includeMadeira()"
                (ngModelChange)="store.setIncludeMadeira($event)"
              />
              <span>Include Madeira Regional Day (1 July)</span>
            </label>
            <label class="toggle-row">
              <input
                type="checkbox"
                [ngModel]="store.showSchoolBreaks()"
                (ngModelChange)="store.setShowSchoolBreaks($event)"
              />
              <span>Highlight Portugal school breaks in Vacation Planner</span>
            </label>
            <label class="form-field compact-field">
              Municipal holiday
              <select
                [ngModel]="selectedMunicipalKey()"
                (ngModelChange)="onMunicipalChange($event)"
                aria-label="Municipal holiday"
              >
                <option value="">None</option>
                @for (preset of municipalPresets; track preset.name) {
                  <option [value]="municipalKey(preset)">{{ preset.name }}</option>
                }
              </select>
            </label>
          </section>

          <section class="settings-group" aria-labelledby="settings-notifications-heading">
            <h3 id="settings-notifications-heading">Event reminders</h3>
            <div class="account-card">
              <div class="account-meta">
                <strong>
                  @if (store.notificationPermission() === 'granted') {
                    Browser notifications active
                  } @else if (store.notificationPermission() === 'denied') {
                    Notifications blocked
                  } @else if (store.notificationPermission() === 'unsupported') {
                    In-app banners only
                  } @else {
                    Notifications off
                  }
                </strong>
                <span>
                  @if (store.notificationPermission() === 'granted') {
                    You'll receive desktop and mobile alerts for events with reminders.
                  } @else if (store.notificationPermission() === 'denied') {
                    Allow notifications for ClearDay in your browser settings to enable alerts.
                  } @else {
                    Enable alerts for upcoming events while ClearDay is open.
                  }
                </span>
              </div>
              @if (store.notificationPermission() === 'default') {
                <button class="secondary-button" type="button" (click)="enableNotifications()">
                  Enable
                </button>
              }
            </div>
          </section>

          <section class="settings-group" aria-labelledby="settings-data-heading">
            <h3 id="settings-data-heading">Import, export &amp; backup</h3>
            <div class="settings-action-row">
              <button class="secondary-button" type="button" (click)="triggerIcsImport()">
                Import calendar (.ics)
              </button>
              <button class="secondary-button" type="button" (click)="exportIcs()">
                Export calendar (.ics)
              </button>
              <button class="secondary-button" type="button" (click)="exportJson()">
                Download backup (.json)
              </button>
              <button class="secondary-button" type="button" (click)="triggerImport()">
                Import backup (.json)
              </button>
            </div>
            <input
              #icsInput
              type="file"
              accept="text/calendar,.ics"
              hidden
              (change)="onImportIcsSelected($event)"
            />
            <input
              #importInput
              type="file"
              accept="application/json,.json"
              hidden
              (change)="onImportFileSelected($event)"
            />
          </section>

          @if (store.firebase.isConfigured) {
            <section class="settings-group" aria-labelledby="settings-account-heading">
              <h3 id="settings-account-heading">Cloud sync</h3>
              @if (store.firebase.user(); as user) {
                <div class="account-card">
                  @if (user.photoURL) {
                    <img
                      [src]="user.photoURL"
                      [alt]="user.displayName || 'Account avatar'"
                      referrerpolicy="no-referrer"
                      width="34"
                      height="34"
                    />
                  }
                  <div class="account-meta">
                    <strong>{{ user.displayName || 'Google Account' }}</strong>
                    <span>{{ user.email }}</span>
                  </div>
                  <button class="secondary-button" type="button" (click)="signOut()">Sign out</button>
                </div>
              } @else {
                <div class="account-card">
                  <div class="account-meta">
                    <strong>Local device mode</strong>
                    <span>Sign in with Google to sync across devices via Firestore.</span>
                  </div>
                  <button
                    class="primary-button"
                    type="button"
                    [disabled]="signingIn()"
                    (click)="signIn()"
                  >
                    {{ signingIn() ? 'Signing in…' : 'Sign in' }}
                  </button>
                </div>
              }
            </section>
          }
        </div>

        <div class="dialog-actions">
          <span></span>
          <button class="primary-button" type="button" (click)="close()">Done</button>
        </div>
      </div>
    </dialog>
  `,
})
export class SettingsDialogComponent {
  protected readonly store = inject(PlannerStoreService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly municipalPresets = PORTUGAL_MUNICIPAL_PRESETS;
  protected readonly signingIn = signal(false);

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');
  private readonly importInput = viewChild<ElementRef<HTMLInputElement>>('importInput');
  private readonly icsInput = viewChild<ElementRef<HTMLInputElement>>('icsInput');
  private signInAttempt = 0;
  private cleanupSignInWatchers: (() => void) | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.clearSignInWatchers());
  }

  protected readonly systemSchemeLabel = computed(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'auto';
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  open(): void {
    queueMicrotask(() => this.dialogEl()?.nativeElement.showModal());
  }

  protected close(): void {
    this.dialogEl()?.nativeElement.close();
  }

  protected onBackdropClick(event: MouseEvent): void {
    handleDialogBackdropClick(this.dialogEl()?.nativeElement, event);
  }

  protected setTheme(mode: ThemeMode): void {
    this.store.setTheme(mode);
  }

  protected municipalKey(preset: MunicipalHoliday): string {
    return `${preset.month}-${preset.day}-${preset.name}`;
  }

  protected selectedMunicipalKey(): string {
    const current = this.store.municipalHoliday();
    return current ? this.municipalKey(current) : '';
  }

  protected onMunicipalChange(key: string): void {
    if (!key) {
      this.store.setMunicipalHoliday(null);
      return;
    }
    const found = this.municipalPresets.find((p) => this.municipalKey(p) === key) ?? null;
    this.store.setMunicipalHoliday(found);
  }

  protected exportIcs(): void {
    exportCalendarIcs(this.store.events(), this.store.categories());
    this.store.showNotice('Exported calendar (.ics).', 'success');
  }

  protected exportJson(): void {
    exportBackupJson(this.store.exportSnapshot());
    this.store.showNotice('Downloaded backup (.json).', 'success');
  }

  protected async enableNotifications(): Promise<void> {
    const result = await this.store.requestNotificationPermission();
    if (result === 'granted') {
      this.store.showNotice('Event reminder alerts enabled.', 'success');
    }
  }

  protected triggerIcsImport(): void {
    this.icsInput()?.nativeElement.click();
  }

  protected async onImportIcsSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const MAX_ICS_BYTES = 2 * 1024 * 1024;
    if (file.size > MAX_ICS_BYTES) {
      this.store.showNotice('Calendar file is too large (max 2 MB).', 'error');
      return;
    }
    const text = await file.text();
    const parsed = parseCalendarIcs(text, this.store.categories());
    if (parsed.length === 0) {
      this.store.showNotice('No valid events were found in that .ics file.', 'error');
      return;
    }
    this.close();
    this.store.requestImportIcs(parsed);
  }

  protected triggerImport(): void {
    this.importInput()?.nativeElement.click();
  }

  protected async onImportFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
    if (file.size > MAX_BACKUP_BYTES) {
      this.store.showNotice('Backup file is too large (max 2 MB).', 'error');
      return;
    }
    const text = await file.text();
    const parsed = parseBackupJson(text);
    if (!parsed) {
      this.store.showNotice('That file is not a valid ClearDay backup JSON.', 'error');
      return;
    }
    this.close();
    this.store.requestImportBackup(parsed);
  }

  protected async signIn(): Promise<void> {
    const attempt = ++this.signInAttempt;
    this.clearSignInWatchers();
    this.signingIn.set(true);
    this.watchReturnToTab(attempt);

    try {
      await this.store.signInWithGoogle();
      if (this.signInAttempt === attempt) {
        this.close();
      }
    } catch (error) {
      if (this.signInAttempt !== attempt) return;
      console.error('Google sign-in failed', error);
      const code = (error as { code?: string })?.code;
      if (code === 'auth/popup-blocked') {
        this.store.showNotice(
          'Your browser blocked the sign-in popup. Allow popups for ClearDay and try again.',
          'warning',
        );
        this.close();
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User intentionally cancelled — stay cleanly ready
      } else {
        this.store.showNotice('Google sign-in could not be completed. Try again.', 'error');
        this.close();
      }
    } finally {
      if (this.signInAttempt === attempt) {
        this.clearSignInWatchers();
        this.signingIn.set(false);
      }
    }
  }

  private watchReturnToTab(attempt: number): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    let leftPage = false;

    const scheduleRecovery = (): void => {
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = setTimeout(() => {
        if (this.signInAttempt !== attempt) return;
        if (!this.store.firebase.user()) {
          this.signInAttempt += 1;
          this.clearSignInWatchers();
          this.signingIn.set(false);
        }
      }, 1200);
    };

    const onBlur = (): void => {
      leftPage = true;
    };
    const onFocus = (): void => {
      if (leftPage) scheduleRecovery();
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        leftPage = true;
      } else if (document.visibilityState === 'visible' && leftPage) {
        scheduleRecovery();
      }
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    this.cleanupSignInWatchers = () => {
      if (graceTimer) clearTimeout(graceTimer);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }

  private clearSignInWatchers(): void {
    this.cleanupSignInWatchers?.();
    this.cleanupSignInWatchers = null;
  }

  protected async signOut(): Promise<void> {
    await this.store.signOut();
    this.close();
  }
}
