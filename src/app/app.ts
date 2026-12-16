import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { AuthGateComponent } from './components/auth-gate/auth-gate.component';
import { CalendarViewComponent } from './components/calendar-view/calendar-view.component';
import { CategoryDialogComponent } from './components/category-dialog/category-dialog.component';
import { ConfirmDialogComponent } from './components/confirm-dialog/confirm-dialog.component';
import { EventDialogComponent } from './components/event-dialog/event-dialog.component';
import { SettingsDialogComponent } from './components/settings-dialog/settings-dialog.component';
import { VacationPlannerComponent } from './components/vacation-planner/vacation-planner.component';
import { CalendarEvent, CalendarEventOccurrence } from './core/models/calendar.models';
import { PlannerStoreService } from './core/services/planner-store.service';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

@Component({
  selector: 'app-root',
  imports: [
    AuthGateComponent,
    CalendarViewComponent,
    VacationPlannerComponent,
    EventDialogComponent,
    CategoryDialogComponent,
    SettingsDialogComponent,
    ConfirmDialogComponent,
  ],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(PlannerStoreService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly swUpdate = inject(SwUpdate, { optional: true });

  protected readonly showInstallButton = signal(false);

  private readonly eventDialog = viewChild(EventDialogComponent);
  private readonly categoryDialog = viewChild(CategoryDialogComponent);
  private readonly settingsDialog = viewChild(SettingsDialogComponent);

  private installPrompt: InstallPromptEvent | null = null;

  protected readonly syncStatusText = computed(() => {
    if (this.store.saveError()) return 'Sync error';
    const user = this.store.firebase.user();
    if (!user) return 'Local';
    const state = this.store.firebase.syncState();
    if (state === 'syncing') return 'Syncing…';
    if (state === 'error') return 'Offline';
    return 'Synced';
  });

  private readonly beforeInstallPrompt = (event: Event): void => {
    if (!('prompt' in event) || typeof event.prompt !== 'function') return;
    event.preventDefault();
    this.showInstallButton.set(true);
    this.installPrompt = event as InstallPromptEvent;
  };

  constructor() {
    const preventPinchWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    };
    const preventMultiTouchZoom = (event: TouchEvent): void => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    };
    const preventSafariGesture = (event: Event): void => {
      event.preventDefault();
    };

    window.addEventListener('beforeinstallprompt', this.beforeInstallPrompt);
    window.addEventListener('wheel', preventPinchWheel, { passive: false });
    document.addEventListener('touchmove', preventMultiTouchZoom, { passive: false });
    document.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    document.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    document.addEventListener('gestureend', preventSafariGesture, { passive: false });

    const checkSwUpdate = (): void => {
      if (this.swUpdate?.isEnabled) {
        void this.swUpdate.checkForUpdate().catch(() => {});
      }
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        checkSwUpdate();
      }
    };
    const swSub = this.swUpdate?.isEnabled
      ? this.swUpdate.versionUpdates.subscribe((evt) => {
          if (evt.type === 'VERSION_READY') {
            document.location.reload();
          }
        })
      : null;
    checkSwUpdate();
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', this.beforeInstallPrompt);
      window.removeEventListener('wheel', preventPinchWheel);
      document.removeEventListener('touchmove', preventMultiTouchZoom);
      document.removeEventListener('gesturestart', preventSafariGesture);
      document.removeEventListener('gesturechange', preventSafariGesture);
      document.removeEventListener('gestureend', preventSafariGesture);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      swSub?.unsubscribe();
    });
  }

  @HostListener('window:keydown', ['$event'])
  protected handleKeyboardShortcut(event: KeyboardEvent): void {
    if (
      (event.ctrlKey || event.metaKey) &&
      (['+', '-', '=', '_', '0'].includes(event.key) ||
        ['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Digit0', 'Numpad0'].includes(event.code))
    ) {
      event.preventDefault();
      return;
    }
    if (this.store.isCheckingAuth() || this.store.showAuthGate()) return;
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;

    const key = event.key.toLowerCase();
    if (key === 'n' && this.store.activeTab() === 'calendar') {
      event.preventDefault();
      this.openNewEvent();
    } else if (key === 't' && this.store.activeTab() === 'calendar') {
      event.preventDefault();
      this.store.goToToday();
    } else if (key === '1' && this.store.activeTab() === 'calendar') {
      this.store.setCalendarView('month');
    } else if (key === '2' && this.store.activeTab() === 'calendar') {
      this.store.setCalendarView('week');
    } else if (key === '3' && this.store.activeTab() === 'calendar') {
      this.store.setCalendarView('agenda');
    }
  }

  protected openNewEvent(payload?: string | { date: string; start?: string }): void {
    if (typeof payload === 'string') {
      this.eventDialog()?.openNew(payload);
    } else if (payload) {
      this.eventDialog()?.openNew(payload.date, payload.start);
    } else {
      this.eventDialog()?.openNew(this.store.selectedDate());
    }
  }

  protected openEditEvent(event: CalendarEvent | CalendarEventOccurrence): void {
    const occDate = 'occurrenceDate' in event ? event.occurrenceDate : event.date;
    this.eventDialog()?.openEdit(event, occDate);
  }

  protected openCategoryEditor(): void {
    this.categoryDialog()?.open();
  }

  protected openSettings(): void {
    this.settingsDialog()?.open();
  }

  protected async installApp(): Promise<void> {
    if (!this.installPrompt) return;
    await this.installPrompt.prompt();
    this.installPrompt = null;
    this.showInstallButton.set(false);
  }
}
