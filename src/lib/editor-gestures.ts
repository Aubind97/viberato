import { audio, ensureAudio } from './audio.svelte';
import { gridStep, removeNotes, snapTick, splitAt, type Snap } from './core/edit';
import type { Frame } from './core/renderer';
import { PART, type Score } from './core/score';
import type { Engine } from './engine.svelte';
import { PIANO_RANGE } from './instruments/piano';

export type Tool = 'pan' | 'select' | 'pencil' | 'erase' | 'split' | Brush;
export type Brush = 'left' | 'right' | 'ignore';

const BRUSH_PART: Record<Brush, number> = { left: PART.left, right: PART.right, ignore: PART.ignore };
const CHORD_TICKS = 10;
const CHORD_SPAN = 12;

export interface EditorContext {
	engine: Engine;
	doc: () => Score;
	selection: Set<number>;
	tool: () => Tool;
	snap: () => Snap;
	checkpoint: () => void;
	/** Notes changed: re-prepare and schedule a save. */
	changed: () => void;
	selectionChanged: () => void;
	/** Only scroll and paint: notes can't be selected, moved or created. */
	paintOnly?: boolean;
}

const TAP_MOVE = 8;
const RESIZE_ZONE = 12;
const MIDDLE_C = 60;

type Drag =
	| { kind: 'scrub'; y: number; t0: number; moved: boolean }
	| { kind: 'marquee'; t0: number; p0: number; moved: boolean }
	| { kind: 'erase'; moved: boolean }
	| { kind: 'paint'; moved: boolean }
	| { kind: 'split'; moved: boolean }
	| {
			kind: 'move' | 'resize';
			anchor: number;
			startTick: number;
			startPitch: number;
			origin: Map<number, { tick: number; durationTicks: number; pitch: number }>;
			moved: boolean;
			tapIndex: number | null;
	  };

/** Piano-roll gestures for the editor. Returns a teardown and the live marquee for rendering. */
export function editorGestures(el: HTMLElement, ctx: EditorContext) {
	const { engine, selection } = ctx;
	const r = engine.renderer;
	let drag: Drag | null = null;
	let pinch: { d0: number; sps0: number } | null = null;
	const pointers = new Map<number, { x: number; y: number }>();
	const state = { marquee: null as Frame['marquee'], split: MIDDLE_C };

	const view = () => ({ time: engine.clock.time(), secondsPerScreen: engine.secondsPerScreen });
	const toTick = (y: number) => engine.prepared!.map.toTick(Math.max(0, r.timeAt(y, view())));
	const local = (e: PointerEvent) => {
		const b = el.getBoundingClientRect();
		return { x: e.clientX - b.left, y: e.clientY - b.top };
	};
	const clampPitch = (p: number) => Math.min(PIANO_RANGE[1], Math.max(PIANO_RANGE[0], p));

	function selectInMarquee(t0: number, t1: number, p0: number, p1: number) {
		const [a, b] = [Math.min(t0, t1), Math.max(t0, t1)];
		const [lo, hi] = [Math.min(p0, p1), Math.max(p0, p1)];
		selection.clear();
		for (const n of engine.prepared!.notes)
			if (n.pitch >= lo && n.pitch <= hi && n.end >= a && n.start <= b) selection.add(n.index);
		ctx.selectionChanged();
	}

	function startNoteDrag(
		index: number,
		kind: 'move' | 'resize',
		x: number,
		y: number,
		tapIndex: number | null
	) {
		const origin = new Map(
			[...selection].map((i) => {
				const n = ctx.doc().notes[i];
				return [i, { tick: n.tick, durationTicks: n.durationTicks, pitch: n.pitch }];
			})
		);
		drag = {
			kind,
			anchor: index,
			startTick: toTick(y),
			startPitch: r.pitchAt(x, -1) ?? 60,
			origin,
			moved: false,
			tapIndex
		};
	}

	/** Paints the touched note's chord (same onset, within an octave) with the brush's hand. */
	function paintAt(x: number, y: number, brush: Brush) {
		const hit = r.noteAt(x, y, view());
		if (!hit) return;
		const notes = ctx.doc().notes;
		const { tick, pitch } = notes[hit.index];
		const part = BRUSH_PART[brush];
		let changed = false;
		for (const n of notes)
			if (
				Math.abs(n.tick - tick) <= CHORD_TICKS &&
				Math.abs(n.pitch - pitch) <= CHORD_SPAN &&
				n.part !== part
			) {
				n.part = part;
				changed = true;
			}
		if (changed) ctx.changed();
	}

	/** Moves the split line to the key under `x`: notes below it go left, the rest right (Ignore stays). */
	function splitTo(x: number, force = false) {
		const pitch = r.pitchAt(x, -1);
		if (pitch === null || (pitch === state.split && !force)) return;
		state.split = pitch;
		const notes = ctx.doc().notes;
		const scope = selection.size ? [...selection] : notes.map((_, i) => i);
		splitAt(
			ctx.doc(),
			scope.filter((i) => notes[i].part !== PART.ignore),
			pitch
		);
		ctx.changed();
	}

	function eraseAt(x: number, y: number) {
		const n = r.noteAt(x, y, view());
		if (!n) return;
		removeNotes(ctx.doc(), new Set([n.index]));
		selection.clear();
		ctx.selectionChanged();
		ctx.changed();
	}

	function down(e: PointerEvent) {
		const p = local(e);
		el.setPointerCapture(e.pointerId);
		if (p.y >= r.hitY) {
			const pitch = r.pitchAt(p.x, p.y);
			if (pitch !== null) void ensureAudio().then(() => audio.play(pitch, 90, 0, 0.5));
			return;
		}
		pointers.set(e.pointerId, p);
		if (pointers.size === 2) {
			drag = null;
			state.marquee = null;
			const [a, b] = [...pointers.values()];
			pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), sps0: engine.secondsPerScreen };
			return;
		}
		const tool = ctx.tool();
		const note = r.noteAt(p.x, p.y, view());

		if (tool in BRUSH_PART) {
			ctx.checkpoint();
			drag = { kind: 'paint', moved: false };
			return paintAt(p.x, p.y, tool as Brush);
		}
		if (tool === 'split') {
			ctx.checkpoint();
			drag = { kind: 'split', moved: false };
			return splitTo(p.x, true);
		}
		if (tool === 'erase') {
			ctx.checkpoint();
			drag = { kind: 'erase', moved: false };
			return eraseAt(p.x, p.y);
		}
		if (note && !ctx.paintOnly) {
			const wasSelected = selection.has(note.index);
			if (!wasSelected) {
				if (tool !== 'select') selection.clear();
				selection.add(note.index);
				ctx.selectionChanged();
			}
			const nearEnd = p.y - r.yAt(note.end, view()) < RESIZE_ZONE;
			return startNoteDrag(
				note.index,
				nearEnd ? 'resize' : 'move',
				p.x,
				p.y,
				wasSelected ? note.index : null
			);
		}
		if (tool === 'pencil') {
			const pitch = r.pitchAt(p.x, -1);
			if (pitch === null) return;
			ctx.checkpoint();
			const index =
				ctx.doc().notes.push({
					tick: snapTick(ctx.doc(), ctx.snap(), toTick(p.y)),
					durationTicks: gridStep(ctx.doc(), ctx.snap()),
					pitch,
					velocity: 80,
					part: pitch < MIDDLE_C ? PART.left : PART.right,
					track: 0
				}) - 1;
			selection.clear();
			selection.add(index);
			ctx.selectionChanged();
			ctx.changed();
			startNoteDrag(index, 'resize', p.x, p.y, null);
			drag!.moved = true; // already checkpointed
			return;
		}
		if (tool === 'select') {
			drag = { kind: 'marquee', t0: r.timeAt(p.y, view()), p0: r.pitchAt(p.x, -1) ?? 60, moved: false };
			return;
		}
		drag = { kind: 'scrub', y: p.y, t0: engine.clock.time(), moved: false };
	}

	function move(e: PointerEvent) {
		if (!pointers.has(e.pointerId)) return;
		const p = local(e);
		pointers.set(e.pointerId, p);
		if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			engine.secondsPerScreen = Math.min(
				8,
				Math.max(1.5, (pinch.sps0 * pinch.d0) / Math.hypot(a.x - b.x, a.y - b.y))
			);
			return;
		}
		if (!drag) return;
		if (drag.kind === 'erase') return eraseAt(p.x, p.y);
		if (drag.kind === 'paint') return paintAt(p.x, p.y, ctx.tool() as Brush);
		if (drag.kind === 'split') return splitTo(p.x);
		if (drag.kind === 'scrub') {
			if (!drag.moved && Math.abs(p.y - drag.y) < TAP_MOVE) return;
			drag.moved = true;
			engine.scrubBy(drag.t0 + (p.y - drag.y) / (r.hitY / engine.secondsPerScreen) - engine.clock.time());
			return;
		}
		if (drag.kind === 'marquee') {
			drag.moved = true;
			const t1 = r.timeAt(p.y, view());
			const p1 = r.pitchAt(p.x, -1) ?? drag.p0;
			state.marquee = { t0: drag.t0, t1, p0: drag.p0, p1 };
			selectInMarquee(drag.t0, t1, drag.p0, p1);
			return;
		}
		const anchor = drag.origin.get(drag.anchor)!;
		const deltaTicks = toTick(p.y) - drag.startTick;
		if (!drag.moved) {
			if (Math.abs(deltaTicks) < 1 && (r.pitchAt(p.x, -1) ?? 0) === drag.startPitch) return;
			ctx.checkpoint();
			drag.moved = true;
		}
		const snap = ctx.snap();
		if (drag.kind === 'move') {
			const d = snapTick(ctx.doc(), snap, anchor.tick + deltaTicks) - anchor.tick;
			const dp = (r.pitchAt(p.x, -1) ?? drag.startPitch) - drag.startPitch;
			for (const [i, o] of drag.origin) {
				ctx.doc().notes[i].tick = Math.max(0, o.tick + d);
				ctx.doc().notes[i].pitch = clampPitch(o.pitch + dp);
			}
		} else {
			const end = snapTick(ctx.doc(), snap, anchor.tick + anchor.durationTicks + deltaTicks);
			const d = end - (anchor.tick + anchor.durationTicks);
			const min = gridStep(ctx.doc(), snap) / 4;
			for (const [i, o] of drag.origin) ctx.doc().notes[i].durationTicks = Math.max(min, o.durationTicks + d);
		}
		ctx.changed();
	}

	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (pinch) {
			if (pointers.size < 2) pinch = null;
			return;
		}
		const d = drag;
		drag = null;
		state.marquee = null;
		if (!d || d.moved) return;
		if (d.kind === 'scrub' || d.kind === 'marquee') {
			selection.clear();
			ctx.selectionChanged();
		} else if ((d.kind === 'move' || d.kind === 'resize') && d.tapIndex !== null && ctx.tool() === 'select') {
			selection.delete(d.tapIndex);
			ctx.selectionChanged();
		}
	}

	el.addEventListener('pointerdown', down);
	el.addEventListener('pointermove', move);
	el.addEventListener('pointerup', up);
	el.addEventListener('pointercancel', up);
	return {
		state,
		destroy() {
			el.removeEventListener('pointerdown', down);
			el.removeEventListener('pointermove', move);
			el.removeEventListener('pointerup', up);
			el.removeEventListener('pointercancel', up);
		}
	};
}
