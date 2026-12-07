import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { PlannerStoreService } from '../../core/services/planner-store.service';
import { handleDialogBackdropClick } from '../../core/utils/dialog.utils';

@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="app-dialog confirm-dialog"
      [attr.closedby]="'any'"
      aria-labelledby="confirm-dialog-title"
      (close)="onNativeClose()"
      (click)="onBackdropClick($event)"
    >
      @if (store.pendingConfirm(); as prompt) {
        <div class="dialog-body">
          <div class="dialog-heading">
            <h2 id="confirm-dialog-title">{{ prompt.title }}</h2>
            <button class="icon-button" type="button" aria-label="Close" (click)="cancel()">
              ×
            </button>
          </div>
          <p class="confirm-message">{{ prompt.message }}</p>
          <div class="dialog-actions">
            <span></span>
            <button class="secondary-button" type="button" (click)="cancel()">Cancel</button>
            <button
              [class]="prompt.danger ? 'danger-solid-button' : 'primary-button'"
              type="button"
              (click)="confirm()"
            >
              {{ prompt.confirmLabel }}
            </button>
          </div>
        </div>
      }
    </dialog>
  `,
})
export class ConfirmDialogComponent {
  protected readonly store = inject(PlannerStoreService);
  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');

  constructor() {
    effect(() => {
      const prompt = this.store.pendingConfirm();
      const dialog = this.dialogEl()?.nativeElement;
      if (!dialog) return;
      if (prompt && !dialog.open) {
        queueMicrotask(() => {
          if (this.store.pendingConfirm() && !dialog.open) {
            dialog.showModal();
          }
        });
      } else if (!prompt && dialog.open) {
        dialog.close();
      }
    });
  }

  protected confirm(): void {
    this.dialogEl()?.nativeElement.close();
    this.store.resolveConfirm(true);
  }

  protected cancel(): void {
    this.dialogEl()?.nativeElement.close();
    this.store.resolveConfirm(false);
  }

  protected onNativeClose(): void {
    if (this.store.pendingConfirm()) {
      this.store.resolveConfirm(false);
    }
  }

  protected onBackdropClick(event: MouseEvent): void {
    handleDialogBackdropClick(this.dialogEl()?.nativeElement, event, () => {
      this.store.resolveConfirm(false);
    });
  }
}
