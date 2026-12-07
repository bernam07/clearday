import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { PlannerStoreService } from '../../core/services/planner-store.service';

@Component({
  selector: 'app-auth-gate',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-stage">
      <section class="auth-glass" aria-labelledby="auth-heading">
        <div class="auth-brand">
          <img class="brand-mark brand-mark-lg" src="icon.svg" alt="" width="40" height="40" />
          <span class="auth-wordmark">ClearDay</span>
        </div>

        <div class="auth-copy">
          <h1 id="auth-heading" class="auth-title">Your calendar and time off, in one quiet place.</h1>
          <p class="auth-subtitle">
            Keep daily schedules, Portugal holidays, and multi-year vacation plans synced privately across phone and desktop.
          </p>
        </div>

        <div class="auth-actions">
          <button
            type="button"
            class="google-btn"
            [disabled]="busy()"
            (click)="handleGoogleSignIn()"
          >
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.62Z"
              />
              <path
                fill="#34A853"
                d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.33A9 9 0 0 0 9 18Z"
              />
              <path
                fill="#FBBC05"
                d="M3.97 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3.01-2.33Z"
              />
              <path
                fill="#EA4335"
                d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A8.96 8.96 0 0 0 9 0 9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
              />
            </svg>
            <span>{{ busy() ? 'Signing in…' : 'Continue with Google' }}</span>
          </button>

          <button
            type="button"
            class="ghost-btn"
            (click)="continueLocal()"
          >
            Continue on this device
          </button>
        </div>

        @if (error()) {
          <p class="form-error auth-error" role="alert">{{ error() }}</p>
        }

        <p class="auth-footnote">
          Private to your Firebase account. No ads, no tracking, export anytime.
        </p>
      </section>
    </main>
  `,
})
export class AuthGateComponent {
  protected readonly store = inject(PlannerStoreService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly busy = signal(false);
  protected readonly error = signal('');

  private attemptId = 0;
  private cleanupListeners: (() => void) | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.clearPendingWatchers());
  }

  protected continueLocal(): void {
    this.attemptId += 1;
    this.clearPendingWatchers();
    this.busy.set(false);
    this.error.set('');
    this.store.continueLocalOnly();
  }

  protected async handleGoogleSignIn(): Promise<void> {
    const currentAttempt = ++this.attemptId;
    this.clearPendingWatchers();
    this.busy.set(true);
    this.error.set('');
    this.watchReturnToTab(currentAttempt);

    try {
      await this.store.signInWithGoogle();
    } catch (err) {
      if (this.attemptId !== currentAttempt) return;
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        this.error.set('');
      } else if (code === 'auth/popup-blocked') {
        this.error.set('Your browser blocked the sign-in popup. Allow popups for ClearDay and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        this.error.set('Add clearday-pt.web.app under Firebase Console → Authentication → Authorized domains.');
      } else {
        this.error.set('Google sign-in failed. Try again.');
      }
    } finally {
      if (this.attemptId === currentAttempt) {
        this.clearPendingWatchers();
        this.busy.set(false);
      }
    }
  }

  /**
   * When a user closes the Google login tab without completing sign-in, strict browser COOP
   * policies can prevent Firebase's popup promise from rejecting promptly. Recover cleanly
   * as soon as focus returns to ClearDay.
   */
  private watchReturnToTab(attempt: number): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    let leftPage = false;

    const scheduleRecovery = (): void => {
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = setTimeout(() => {
        if (this.attemptId !== attempt) return;
        if (!this.store.firebase.user()) {
          this.attemptId += 1;
          this.clearPendingWatchers();
          this.busy.set(false);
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

    this.cleanupListeners = () => {
      if (graceTimer) clearTimeout(graceTimer);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }

  private clearPendingWatchers(): void {
    this.cleanupListeners?.();
    this.cleanupListeners = null;
  }
}
