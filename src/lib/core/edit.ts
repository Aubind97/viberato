import { PART, endTick, ulid, type Score } from './score';
import { bars, type TempoMap } from './tempo';

export const SNAPS = ['bar', '1/4', '1/8', '1/16', '1/8t', 'off'] as const;
export type Snap = (typeof SNAPS)[number];

const DIVISOR: Record<Exclude<Snap, 'bar' | 'off'>, number> = { '1/4': 1, '1/8': 2, '1/16': 4, '1/8t': 3 };

export function snapTick(score: Score, snap: Snap, tick: number): number {
	if (snap === 'off') return Math.max(0, Math.round(tick));
	if (snap === 'bar') {
		const starts = bars(score.ppq, score.timeSignatures, Math.max(endTick(score), tick) + score.ppq * 8).map(
			(b) => b.tick
		);
		return starts.reduce((best, b) => (Math.abs(b - tick) < Math.abs(best - tick) ? b : best), 0);
	}
	const g = score.ppq / DIVISOR[snap];
	return Math.max(0, Math.round(tick / g) * g);
}

/** Length of one grid step in ticks (a beat when snapping to bars or off). */
export function gridStep(score: Score, snap: Snap): number {
	return snap === 'bar' || snap === 'off' ? score.ppq : score.ppq / DIVISOR[snap];
}

export function quantize(score: Score, indices: Iterable<number>, snap: Snap, lengths: boolean) {
	const step = gridStep(score, snap);
	for (const i of indices) {
		const n = score.notes[i];
		const end = n.tick + n.durationTicks;
		n.tick = snapTick(score, snap, n.tick);
		n.durationTicks = lengths
			? Math.max(step, Math.round((end - n.tick) / step) * step)
			: Math.max(1, end - n.tick);
	}
}

export function splitAt(score: Score, indices: Iterable<number>, pitch: number) {
	for (const i of indices) score.notes[i].part = score.notes[i].pitch < pitch ? PART.left : PART.right;
}

/** Inserts or replaces the event at `tick`, keeping the list sorted. */
function upsert<T extends { tick: number }>(list: T[], event: T) {
	const i = list.findIndex((e) => e.tick === event.tick);
	if (i >= 0) list[i] = event;
	else list.push(event);
	list.sort((a, b) => a.tick - b.tick);
}

export const setTempoAt = (score: Score, tick: number, bpm: number) =>
	upsert(score.tempos, { tick, bpm: Math.min(400, Math.max(10, bpm)) });

export const setSignatureAt = (score: Score, tick: number, numerator: number, denominator: number) =>
	upsert(score.timeSignatures, { tick, numerator, denominator });

/** Saves a range (in seconds) as a named section, in ticks so it survives tempo edits. */
export function addSection(score: Score, map: TempoMap, [a, b]: [number, number], name: string) {
	score.sections.push({
		id: ulid(),
		name: name.trim() || String(score.sections.length + 1),
		startTick: Math.round(map.toTick(a)),
		endTick: Math.round(map.toTick(b))
	});
	score.sections.sort((x, y) => x.startTick - y.startTick);
}

type Editable = Pick<Score, 'notes' | 'tempos' | 'timeSignatures' | 'sections'>;
const MAX_HISTORY = 60;

/** Snapshot undo/redo of the editable parts of a score. */
export class History {
	private past: Editable[] = [];
	private future: Editable[] = [];

	/** `clone` defaults to structuredClone; pass a snapshot function for reactive proxies. */
	constructor(
		private score: Score,
		private clone: <T>(v: T) => T = (v) => structuredClone(v)
	) {}

	private snapshot(): Editable {
		const { notes, tempos, timeSignatures, sections } = this.score;
		return this.clone({ notes, tempos, timeSignatures, sections });
	}

	/** Call before a change. */
	checkpoint() {
		this.past.push(this.snapshot());
		if (this.past.length > MAX_HISTORY) this.past.shift();
		this.future = [];
	}

	undo(): boolean {
		const prev = this.past.pop();
		if (!prev) return false;
		this.future.push(this.snapshot());
		Object.assign(this.score, prev);
		return true;
	}

	redo(): boolean {
		const next = this.future.pop();
		if (!next) return false;
		this.past.push(this.snapshot());
		Object.assign(this.score, next);
		return true;
	}
}

export function removeNotes(score: Score, indices: Set<number>) {
	score.notes = score.notes.filter((_, i) => !indices.has(i));
}
