import { PART } from './core/score';
import type { Prepared } from './core/prepare';
import { readRenderColors } from './theme';

/** Draws every note of a piece, time across and pitch up, filling the canvas. */
export function drawMinimap(canvas: HTMLCanvasElement, p: Prepared) {
	const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
	const h = (canvas.height = canvas.clientHeight * devicePixelRatio);
	const g = canvas.getContext('2d')!;
	const c = readRenderColors();
	const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
	const span = Math.max(12, p.maxPitch - p.minPitch + 1);
	const d = p.duration || 1;
	g.clearRect(0, 0, w, h);
	for (const n of p.notes) {
		g.fillStyle = hex(
			n.part === PART.left ? c['note-left'] : n.part === PART.right ? c['note-right'] : c['note-ignore']
		);
		const x = (n.start / d) * w;
		const y = h - ((n.pitch - p.minPitch + 1) / span) * h;
		g.fillRect(x, y, Math.max(1, ((n.end - n.start) / d) * w), Math.max(1.5, h / span));
	}
}
