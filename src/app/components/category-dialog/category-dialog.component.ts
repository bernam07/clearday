import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PlannerStoreService } from '../../core/services/planner-store.service';
import { handleDialogBackdropClick } from '../../core/utils/dialog.utils';

@Component({
  selector: 'app-category-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialogEl
      class="app-dialog"
      [attr.closedby]="'any'"
      aria-labelledby="category-dialog-title"
      (close)="onNativeClose()"
      (click)="onBackdropClick($event)"
    >
      <form class="dialog-body dialog-form" (ngSubmit)="close()">
        <div class="dialog-heading">
          <div>
            <h2 id="category-dialog-title">Manage calendars</h2>
            <p class="dialog-subtitle">Rename, recolor, reorder, or add custom calendars.</p>
          </div>
          <button class="icon-button" type="button" aria-label="Close" (click)="close()">×</button>
        </div>

        <div class="dialog-scroll">
          <div class="category-editor-list">
            @for (category of store.categories(); track category.id) {
              <div
                class="category-editor-row"
                [class.is-dragging]="draggingId() === category.id"
                [draggable]="!category.locked"
                (dragstart)="startDrag(category.id)"
                (dragover)="$event.preventDefault()"
                (drop)="dropOn(category.id)"
                (dragend)="stopDrag()"
              >
                <span
                  class="drag-handle"
                  [title]="category.locked ? 'System calendar' : 'Drag to reorder'"
                >
                  {{ category.locked ? '·' : '⠿' }}
                </span>
                <input
                  type="color"
                  [value]="category.color"
                  (change)="store.updateCategoryColor(category.id, $any($event.target).value)"
                  [name]="'color-' + category.id"
                  [attr.aria-label]="'Color for ' + category.name"
                />
                <input
                  type="text"
                  [value]="category.name"
                  (change)="store.updateCategoryName(category.id, $any($event.target).value)"
                  [name]="'name-' + category.id"
                  maxlength="30"
                  [attr.aria-label]="'Name of ' + category.name"
                />
                <button
                  class="remove-category"
                  type="button"
                  [disabled]="category.locked"
                  [attr.aria-label]="'Delete category ' + category.name"
                  (click)="deleteCategory(category.id)"
                >
                  ×
                </button>
              </div>
            }
          </div>

          <div class="category-add-row">
            <label class="form-field">
              New calendar
              <input
                type="text"
                name="newCategoryName"
                maxlength="30"
                placeholder="Health, Side project…"
                [ngModel]="newName()"
                (ngModelChange)="newName.set($event)"
              />
            </label>
            <label class="form-field color-field">
              Color
              <input
                type="color"
                name="newCategoryColor"
                [ngModel]="newColor()"
                (ngModelChange)="newColor.set($event)"
              />
            </label>
            <button class="secondary-button" type="button" (click)="addCategory()">Add</button>
          </div>

          @if (formError()) {
            <p class="form-error" role="alert">{{ formError() }}</p>
          }
        </div>

        <div class="dialog-actions">
          <span></span>
          <button class="primary-button" type="submit">Done</button>
        </div>
      </form>
    </dialog>
  `,
})
export class CategoryDialogComponent {
  protected readonly store = inject(PlannerStoreService);

  private readonly dialogEl = viewChild<ElementRef<HTMLDialogElement>>('dialogEl');

  protected readonly newName = signal('');
  protected readonly newColor = signal('#5ea683');
  protected readonly formError = signal('');
  protected readonly draggingId = signal<string | null>(null);

  open(): void {
    this.formError.set('');
    queueMicrotask(() => this.dialogEl()?.nativeElement.showModal());
  }

  protected addCategory(): void {
    const error = this.store.addCategory(this.newName(), this.newColor());
    if (error) {
      this.formError.set(error);
      return;
    }
    this.newName.set('');
    this.formError.set('');
  }

  protected deleteCategory(id: string): void {
    const error = this.store.deleteCategory(id);
    this.formError.set(error ?? '');
  }

  protected startDrag(id: string): void {
    this.draggingId.set(id);
  }

  protected dropOn(targetId: string): void {
    const sourceId = this.draggingId();
    if (sourceId) {
      this.store.reorderCategories(sourceId, targetId);
    }
    this.draggingId.set(null);
  }

  protected stopDrag(): void {
    this.draggingId.set(null);
  }

  protected close(): void {
    this.dialogEl()?.nativeElement.close();
  }

  protected onNativeClose(): void {
    this.draggingId.set(null);
  }

  protected onBackdropClick(event: MouseEvent): void {
    handleDialogBackdropClick(this.dialogEl()?.nativeElement, event, () => {
      this.draggingId.set(null);
    });
  }
}
