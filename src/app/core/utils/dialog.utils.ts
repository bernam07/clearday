/**
 * Light-dismiss fallback for browsers without native `<dialog closedby="any">` support (e.g. Safari).
 * Checks pointer coordinates against the dialog content box so drag-releases or padding clicks
 * inside the dialog do not falsely dismiss it.
 */
export function handleDialogBackdropClick(
  dialog: HTMLDialogElement | undefined,
  event: MouseEvent,
  onClose?: () => void,
): void {
  if (!dialog) return;
  if ('closedBy' in HTMLDialogElement.prototype) return;
  if (event.target !== dialog) return;

  const rect = dialog.getBoundingClientRect();
  const isInsideContent =
    rect.top <= event.clientY &&
    event.clientY <= rect.top + rect.height &&
    rect.left <= event.clientX &&
    event.clientX <= rect.left + rect.width;

  if (isInsideContent) return;
  dialog.close();
  onClose?.();
}
