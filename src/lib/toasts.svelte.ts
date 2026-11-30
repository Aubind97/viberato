export interface Toast {
	id: number;
	text: string;
	tone: 'info' | 'success' | 'warning' | 'danger';
}

export const toasts: Toast[] = $state([]);
let next = 0;

export function toast(text: string, tone: Toast['tone'] = 'info', ms = 3500) {
	const id = next++;
	toasts.push({ id, text, tone });
	setTimeout(() => dismiss(id), ms);
}

export function dismiss(id: number) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i >= 0) toasts.splice(i, 1);
}
