// Prevents a modal from closing when a user clicks/drags inside the popup
// and releases the mouse button outside on the dark backdrop overlay.
export const backdropCloseProps = (onClose) => ({
  onMouseDown: (e) => {
    e.currentTarget.dataset.backdropMousedown = e.target === e.currentTarget ? '1' : '0';
  },
  onClick: (e) => {
    const startedOnBackdrop = e.currentTarget.dataset.backdropMousedown === '1';
    delete e.currentTarget.dataset.backdropMousedown;
    if (startedOnBackdrop && e.target === e.currentTarget) {
      onClose?.();
    }
  }
});
