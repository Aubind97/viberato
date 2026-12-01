import { PART, type Score } from './score';
import { bars } from './tempo';

export type Duration = 'w' | 'h' | 'q' | '8' | '16';

/** A written note, chord or rest. Ticks are on the 16th-note grid. */
export interface NoteEvent {
	tick: number;
	ticks: number;
	duration: Duration;
	dots: 0 | 1;
	rest: boolean;
	/** Ascending. */
	pitches: number[];
	/** VexFlow keys, spelled for the key signature: `bb/4`. */
	keys: string[];
	fingers: (number | undefined)[];
	/** Score note indices that start here (not on tied continuations). */
	indices: number[];
	/** Tied to the next event of the same voice. */
	tie: boolean;
}

export interface Measure {
	tick: number;
	ticks: number;
	numerator: number;
	denominator: number;
	/** [treble (right hand), bass (left hand)], each with 1–2 voices. A second voice's rests are spacers. */
	staves: [NoteEvent[][], NoteEvent[][]];
}

export interface Notation {
	/** VexFlow key signature, e.g. `Bb`. */
	key: string;
	measures: Measure[];
}

/** Written values in 16ths, longest first. */
const VALUES: { units: number; duration: Duration; dots: 0 | 1 }[] = [
	{ units: 16, duration: 'w', dots: 0 },
	{ units: 12, duration: 'h', dots: 1 },
	{ units: 8, duration: 'h', dots: 0 },
	{ units: 6, duration: 'q', dots: 1 },
	{ units: 4, duration: 'q', dots: 0 },
	{ units: 3, duration: '8', dots: 1 },
	{ units: 2, duration: '8', dots: 0 },
	{ units: 1, duration: '16', dots: 0 }
];

const MAJOR_FIFTHS: Record<number, number> = {
	0: 0,
	7: 1,
	2: 2,
	9: 3,
	4: 4,
	11: 5,
	6: 6,
	1: -5,
	8: -4,
	3: -3,
	10: -2,
	5: -1
};
const KEY_NAMES: Record<number, string> = {
	[-6]: 'Gb',
	[-5]: 'Db',
	[-4]: 'Ab',
	[-3]: 'Eb',
	[-2]: 'Bb',
	[-1]: 'F',
	0: 'C',
	1: 'G',
	2: 'D',
	3: 'A',
	4: 'E',
	5: 'B',
	6: 'F#'
};
const SHARPS = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const FLATS = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** Circle-of-fifths position of a key (`Bb` major, `A` minor…); unknown keys are C. */
export function fifths(key = 'C', scale = 'major'): number {
	const m = /^([A-Ga-g])([#b]?)/.exec(key);
	if (!m) return 0;
	const pc = (LETTERS[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
	return MAJOR_FIFTHS[scale === 'minor' ? (pc + 3) % 12 : pc];
}

export const spell = (pitch: number, fifths: number) =>
	`${(fifths < 0 ? FLATS : SHARPS)[pitch % 12]}/${Math.floor(pitch / 12) - 1}`;

interface Q {
	s: number;
	e: number;
	pitch: number;
	index: number;
	finger?: number;
}
interface Chord {
	s: number;
	e: number;
	notes: Q[];
}

const BEAT = 4;

function group(notes: Q[]): Chord[] {
	const out: Chord[] = [];
	for (const n of notes) {
		const last = out.at(-1);
		if (last?.s === n.s) {
			last.e = Math.max(last.e, n.e);
			last.notes.push(n);
		} else out.push({ s: n.s, e: n.e, notes: [n] });
	}
	return out;
}

/**
 * Splits one hand into at most two voices. Voice 1 holds each chord until the next onset;
 * notes held at least a beat past the next onset go to voice 2 at their full length.
 */
export function voices(notes: Q[]): [Chord[], Chord[]] {
	const sorted = [...notes].sort((a, b) => a.s - b.s || a.pitch - b.pitch);
	const onsets = [...new Set(sorted.map((n) => n.s))];
	const v1: Q[] = [];
	const v2: Q[] = [];
	let o = 0;
	for (const n of sorted) {
		while (onsets[o] <= n.s) o++;
		const next = onsets[o] ?? Infinity;
		if (n.e - next >= BEAT) v2.push(n);
		else v1.push({ ...n, e: Math.min(n.e, next) });
	}
	const second = group(v2);
	second.forEach((c, i) => (c.e = Math.min(c.e, second[i + 1]?.s ?? Infinity)));
	return [group(v1), second];
}

/** Converts MIDI-like notes to written notation: bars, two staves, ≤ 2 voices per hand, 16th grid. */
export function notation(score: Score): Notation {
	const grid = score.ppq / 4;
	const ks = score.keySignatures[0];
	const f = fifths(ks?.key, ks?.scale);
	const q: Q[] = [];
	score.notes.forEach((n, index) => {
		if (n.part === PART.ignore) return;
		const s = Math.round(n.tick / grid);
		const e = Math.max(s + 1, Math.round((n.tick + n.durationTicks) / grid));
		q.push({ s, e, pitch: n.pitch, index, finger: n.finger });
	});
	const end = Math.max(1, ...q.map((n) => n.e));
	const measures: Measure[] = bars(score.ppq, score.timeSignatures, end * grid).map((b) => ({
		tick: b.tick,
		ticks: b.beatTicks * b.numerator,
		numerator: b.numerator,
		denominator: b.denominator,
		staves: [[], []]
	}));
	const unit = (m: Measure) => [Math.round(m.tick / grid), Math.round((m.tick + m.ticks) / grid)];

	for (const [staff, part] of [
		[0, PART.right],
		[1, PART.left]
	] as const) {
		voices(q.filter((n) => score.notes[n.index].part === part)).forEach((chords, v) => {
			if (v === 1 && !chords.length) return;
			const out = measures.map(() => [] as NoteEvent[]);
			const emit = (s: number, e: number, chord: Chord | null) => {
				const notes = chord ? [...chord.notes].sort((a, b) => a.pitch - b.pitch) : [];
				let first = true;
				for (let mi = 0; mi < measures.length && s < e; mi++) {
					const [ms, me] = unit(measures[mi]);
					if (me <= s) continue;
					while (s < Math.min(e, me)) {
						const left = Math.min(e, me) - s;
						const inBeat = (s - ms) % BEAT;
						// Off-beat values start on their own grid and stop at the next beat, so beats stay visible.
						const value = VALUES.find(
							(x) =>
								x.units <= left &&
								(inBeat === 0 ||
									(inBeat + x.units <= BEAT && inBeat % (x.dots ? (x.units / 3) * 2 : x.units) === 0))
						)!;
						out[mi].push({
							tick: s * grid,
							ticks: value.units * grid,
							duration: value.duration,
							dots: value.dots,
							rest: !chord,
							pitches: notes.map((n) => n.pitch),
							keys: notes.map((n) => spell(n.pitch, f)),
							fingers: notes.map((n) => n.finger),
							indices: first ? notes.map((n) => n.index) : [],
							tie: !!chord && s + value.units < e
						});
						first = false;
						s += value.units;
					}
				}
			};
			let pos = 0;
			for (const c of chords) {
				if (c.s > pos) emit(pos, c.s, null);
				emit(c.s, c.e, c);
				pos = c.e;
			}
			const [, last] = unit(measures.at(-1)!);
			if (pos < last) emit(pos, last, null);
			out.forEach((events, mi) => {
				if (v === 0 || events.some((e) => !e.rest)) measures[mi].staves[staff].push(events);
			});
		});
	}
	return { key: KEY_NAMES[f], measures };
}
