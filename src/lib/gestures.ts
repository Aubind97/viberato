import { inputs } from './core/input';
import type { Engine } from './engine.svelte';

const TAP_MOVE = 8;
const LONG_PRESS_MS = 450;
const MIN_ZOOM = 1.5;
const MAX_ZOOM = 8;

interface Options {
	snap: (t: number) => number;
	onTap: () => void;
	onZoom: (secondsPerScreen: number) => void;
}

/**
 * Practice-screen gestures on the renderer element:
 * keyboard area = touch keyboard; note area = drag to scrub (with inertia), pinch to zoom,
 * long-press then drag to draw an A–B loop, tap to toggle controls.
 */
export function practiceGestures(el: HTMLElement, engine: Engine, o: Options): () => void {
	const r = engine.renderer;
	const touchKeys = new Map<number, number>(); // pointerId -> pitch
	const pointers = new Map<number, { x: number; y: number }>();
	let drag: {
		y: number;
		t0: number;
		moved: boolean;
		loopFrom: number | null;
		samples: [number, number][];
	} | null = null;
	let pinch: { d0: number; sps0: number } | null = null;
	let longPress: ReturnType<typeof setTimeout> | undefined;

	const local = (e: PointerEvent) => {
		const b = el.getBoundingClientRect();
		return { x: e.clientX - b.left, y: e.clientY - b.top };
	};
	const frame = () => ({ time: engine.clock.time(), secondsPerScreen: engine.secondsPerScreen });
	const pressKey = (id: number, pitch: number | null) => {
		const prev = touchKeys.get(id);
		if (prev === pitch) return;
		if (prev !== undefined) inputs.emit({ type: 'off', pitch: prev, source: 'touch' });
		if (pitch === null) touchKeys.delete(id);
		else {
			touchKeys.set(id, pitch);
			inputs.emit({ type: 'on', pitch, velocity: 90, source: 'touch' });
		}
	};
	const distance = () => {
		const [a, b] = [...pointers.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	};

	function down(e: PointerEvent) {
		const p = local(e);
		el.setPointerCapture(e.pointerId);
		if (p.y >= r.hitY) return pressKey(e.pointerId, r.pitchAt(p.x, p.y));
		pointers.set(e.pointerId, p);
		if (pointers.size === 2) {
			clearTimeout(longPress);
			drag = null;
			pinch = { d0: distance(), sps0: engine.secondsPerScreen };
			return;
		}
		drag = {
			y: p.y,
			t0: engine.clock.time(),
			moved: false,
			loopFrom: null,
			samples: [[performance.now(), p.y]]
		};
		engine.velocity = 0;
		longPress = setTimeout(() => {
			if (drag && !drag.moved) drag.loopFrom = o.snap(r.timeAt(drag.y, frame()));
		}, LONG_PRESS_MS);
	}

	function move(e: PointerEvent) {
		const p = local(e);
		if (touchKeys.has(e.pointerId)) return pressKey(e.pointerId, p.y >= r.hitY ? r.pitchAt(p.x, p.y) : null);
		if (!pointers.has(e.pointerId)) return;
		pointers.set(e.pointerId, p);
		if (pinch && pointers.size === 2) {
			const sps = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (pinch.sps0 * pinch.d0) / distance()));
			engine.secondsPerScreen = sps;
			return o.onZoom(sps);
		}
		if (!drag) return;
		const dy = p.y - drag.y;
		if (!drag.moved && Math.abs(dy) < TAP_MOVE) return;
		if (!drag.moved) clearTimeout(longPress);
		drag.moved = true;
		if (drag.loopFrom !== null) {
			engine.setLoop([drag.loopFrom, o.snap(r.timeAt(p.y, frame()))]);
			return;
		}
		const pps = r.hitY / engine.secondsPerScreen;
		engine.scrubBy(drag.t0 + dy / pps - engine.clock.time());
		drag.samples.push([performance.now(), p.y]);
		if (drag.samples.length > 5) drag.samples.shift();
	}

	function up(e: PointerEvent) {
		if (touchKeys.has(e.pointerId)) return pressKey(e.pointerId, null);
		pointers.delete(e.pointerId);
		if (pinch) {
			if (pointers.size < 2) pinch = null;
			return;
		}
		clearTimeout(longPress);
		if (!drag) return;
		if (!drag.moved && drag.loopFrom === null) o.onTap();
		else if (drag.loopFrom === null && drag.samples.length > 1) {
			const [t0, y0] = drag.samples[0];
			const [t1, y1] = drag.samples.at(-1)!;
			const pps = r.hitY / engine.secondsPerScreen;
			if (t1 - t0 > 0 && performance.now() - t1 < 80) engine.velocity = ((y1 - y0) / pps / (t1 - t0)) * 1000;
		}
		drag = null;
	}

	el.addEventListener('pointerdown', down);
	el.addEventListener('pointermove', move);
	el.addEventListener('pointerup', up);
	el.addEventListener('pointercancel', up);
	return () => {
		clearTimeout(longPress);
		for (const id of touchKeys.keys()) pressKey(id, null);
		el.removeEventListener('pointerdown', down);
		el.removeEventListener('pointermove', move);
		el.removeEventListener('pointerup', up);
		el.removeEventListener('pointercancel', up);
	};
}
