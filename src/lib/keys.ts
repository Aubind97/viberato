/** Keyboard shortcuts must not fire while a form control or button has focus. */
export const inControl = (e: KeyboardEvent) =>
	e.target instanceof Element &&
	!!e.target.closest('input, select, textarea, button, [role="slider"], [contenteditable]');
