import type { PlayNote, Prepared } from './prepare';

export type Mode = 'listen' | 'wait' | 'playAlong';
export type Sensitivity = 'relaxed' | 'normal' | 'strict';
export type WrongNotes = 'alert' | 'force';

export const SENSITIVITY = {
	relaxed: { chordWindow: 0.06, earlyBeats: 1, rule: 'any' },
	normal: { chordWindow: 0.03, earlyBeats: 0.5, rule: 'all' },
	strict: { chordWindow: 0.015, earlyBeats: 0.25, rule: 'held' }
} as const;

export interface PracticeOptions {
	mode: Mode;
	parts: number[]; // parts the user plays
	sensitivity: Sensitivity;
	wrongNotes: WrongNotes;
	range: [number, number]; // playable pitches (calibrated keyboard)
}

export interface Chord {
	start: number;
	pitches: number[];
	notes: PlayNote[];
}

export type Feedback = { kind: 'hit' | 'wrong'; pitch: number };

/** Whether the user is expected to play this note (else the app autoplays it, unless ignored). */
export function isPractised(n: PlayNote, o: PracticeOptions): boolean {
	return o.mode !== 'listen' && o.parts.includes(n.part) && n.pitch >= o.range[0] && n.pitch <= o.range[1];
}

export function chords(prepared: Prepared, o: PracticeOptions): Chord[] {
	const window = SENSITIVITY[o.sensitivity].chordWindow;
	const out: Chord[] = [];
	for (const n of prepared.notes) {
		if (!isPractised(n, o)) continue;
		const last = out.at(-1);
		if (last && n.start - last.start <= window) {
			if (!last.pitches.includes(n.pitch)) last.pitches.push(n.pitch);
			last.notes.push(n);
		} else out.push({ start: n.start, pitches: [n.pitch], notes: [n] });
	}
	return out;
}

/**
 * Wait-mode matcher. Pure: the engine feeds it input and song time,
 * and holds the clock at `holdAt()` while it returns a value.
 */
export class WaitMatcher {
	private index = 0;
	private struck = new Set<number>();
	readonly held = new Set<number>();

	constructor(
		readonly chords: Chord[],
		private o: PracticeOptions,
		private beatSeconds: (t: number) => number
	) {}

	get current(): Chord | undefined {
		return this.chords[this.index];
	}

	seek(t: number) {
		this.index = this.chords.findIndex((c) => c.start >= t - 1e-6);
		if (this.index < 0) this.index = this.chords.length;
		this.struck.clear();
	}

	noteOn(pitch: number, t: number): Feedback {
		this.held.add(pitch);
		const c = this.current;
		const early = SENSITIVITY[this.o.sensitivity].earlyBeats * this.beatSeconds(c?.start ?? t);
		if (c && c.pitches.includes(pitch) && t >= c.start - early) {
			this.struck.add(pitch);
			return { kind: 'hit', pitch };
		}
		if (c && c.pitches.includes(pitch)) return { kind: 'hit', pitch }; // right key, too early: neither counted nor wrong
		if (this.o.wrongNotes === 'force') this.struck.clear();
		return { kind: 'wrong', pitch };
	}

	noteOff(pitch: number) {
		this.held.delete(pitch);
	}

	private satisfied(c: Chord): boolean {
		const rule = SENSITIVITY[this.o.sensitivity].rule;
		if (rule === 'any') return this.struck.size > 0;
		if (rule === 'all') return c.pitches.every((p) => this.struck.has(p));
		return c.pitches.every((p) => this.struck.has(p) && this.held.has(p));
	}

	/** Advances past satisfied chords; returns the time to hold the clock at, if any. */
	update(t: number): number | null {
		for (let c = this.current; c; c = this.current) {
			if (this.satisfied(c)) {
				this.index++;
				this.struck.clear();
				continue;
			}
			return t >= c.start ? c.start : null;
		}
		return null;
	}
}

/** Play-along: a note-on is a hit when a practised note of that pitch starts within the early window. */
export function playAlongFeedback(
	prepared: Prepared,
	o: PracticeOptions,
	pitch: number,
	t: number,
	beatSeconds: number
): Feedback {
	const w = SENSITIVITY[o.sensitivity].earlyBeats * beatSeconds;
	const hit = prepared.notes.some(
		(n) => n.pitch === pitch && Math.abs(n.start - t) <= w && isPractised(n, o)
	);
	return { kind: hit ? 'hit' : 'wrong', pitch };
}
