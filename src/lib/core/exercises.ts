import { PART, SCHEMA_VERSION, type Note, type Score } from './score';

export const CATEGORIES = ['fiveFinger', 'scales', 'arpeggios', 'chords'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Hands = 'left' | 'right' | 'both';

export interface Exercise {
	id: string; // stable: practice history is stored under it
	title: string;
	category: Category;
	level: 1 | 2 | 3;
	hands: Hands;
	build: () => Score;
}

const PPQ = 480;
const BPM = { 1: 60, 2: 72, 3: 88 } as const;
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const TONIC = { C: 60, G: 67, F: 65, A: 69 } as const; // right hand; left hand plays an octave below
type Key = keyof typeof TONIC;

/** One beat-long (or `beats`-long) event: a note or a chord, with one finger per pitch. */
interface Step {
	pitches: number[];
	fingers: number[];
}
interface Voice {
	part: number;
	steps: Step[];
	beats?: number;
}

const single = (pitches: number[], fingers: number[]): Step[] =>
	pitches.map((p, i) => ({ pitches: [p], fingers: [fingers[i]] }));
/** Up then back down, without repeating the top note. */
const upDown = <T>(xs: T[]) => [...xs, ...xs.slice(0, -1).reverse()];

function toScore(id: string, title: string, level: Exercise['level'], voices: Voice[], key: string): Score {
	const notes: Note[] = [];
	for (const v of voices) {
		const len = (v.beats ?? 1) * PPQ;
		v.steps.forEach((s, i) =>
			s.pitches.forEach((pitch, j) =>
				notes.push({
					tick: i * len,
					durationTicks: len - PPQ / 8,
					pitch,
					velocity: 80,
					part: v.part,
					track: 0,
					finger: s.fingers[j]
				})
			)
		);
	}
	notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
	return {
		id,
		title,
		composer: '',
		difficulty: level,
		ppq: PPQ,
		tracks: [{ name: title, instrument: 'piano', channel: 0 }],
		tempos: [{ tick: 0, bpm: BPM[level] }],
		timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
		keySignatures: [{ tick: 0, key: key.replace('m', ''), scale: key.endsWith('m') ? 'minor' : 'major' }],
		sections: [],
		notes,
		controls: [],
		createdAt: 0,
		updatedAt: 0,
		schemaVersion: SCHEMA_VERSION
	};
}

const voices = (hands: Hands, right: (tonic: number) => Voice, left: (tonic: number) => Voice, key: Key) =>
	[hands !== 'left' && right(TONIC[key]), hands !== 'right' && left(TONIC[key] - 12)].filter(
		(v): v is Voice => !!v
	);

// Ascending fingerings; descending plays them in reverse.
const SCALE_FINGERS = {
	right: {
		1: [1, 2, 3, 1, 2, 3, 4, 5],
		2: [1, 2, 3, 1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 4, 5]
	},
	left: {
		1: [5, 4, 3, 2, 1, 3, 2, 1],
		2: [5, 4, 3, 2, 1, 3, 2, 1, 4, 3, 2, 1, 3, 2, 1]
	},
	// F major, right hand: the 4th finger takes B♭.
	rightF: {
		1: [1, 2, 3, 4, 1, 2, 3, 4],
		2: [1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 4, 1, 2, 3, 4]
	}
} as const;

export function scalePitches(tonic: number, minor: boolean, octaves: number): number[] {
	const steps = minor ? MINOR : MAJOR;
	return Array.from({ length: octaves * 7 + 1 }, (_, d) => tonic + steps[d % 7] + 12 * Math.floor(d / 7));
}

function scale(key: Key, hands: Hands, octaves: 1 | 2, minor = false) {
	const voice = (part: number, fingers: readonly number[]) => (tonic: number) => ({
		part,
		steps: single(upDown(scalePitches(tonic, minor, octaves)), upDown([...fingers]))
	});
	const rh = key === 'F' ? SCALE_FINGERS.rightF : SCALE_FINGERS.right;
	return voices(hands, voice(PART.right, rh[octaves]), voice(PART.left, SCALE_FINGERS.left[octaves]), key);
}

function fiveFinger(key: Key, hands: Hands) {
	const voice = (part: number, fingers: number[]) => (tonic: number) => ({
		part,
		steps: single(upDown(MAJOR.slice(0, 5).map((s) => tonic + s)), upDown(fingers))
	});
	return voices(hands, voice(PART.right, [1, 2, 3, 4, 5]), voice(PART.left, [5, 4, 3, 2, 1]), key);
}

const triad = (root: number) => [root, root + 4, root + 7];

/** Root-position broken chords (1-3-5-3), ending on the first chord's root. */
function brokenChords(roots: number[], hand: 'left' | 'right'): Voice[] {
	const shift = hand === 'left' ? -12 : 0;
	const fingers = hand === 'left' ? [5, 3, 1, 3] : [1, 3, 5, 3];
	const pitches = roots.flatMap((r) => {
		const [a, b, c] = triad(r + shift);
		return [a, b, c, b];
	});
	pitches.push(roots[0] + shift);
	return [
		{
			part: hand === 'left' ? PART.left : PART.right,
			steps: single(pitches, [...roots.flatMap(() => fingers), fingers[0]])
		}
	];
}

function arpeggio(tonic: number): Voice[] {
	const up = [0, 4, 7, 12, 16, 19, 24].map((s) => tonic + s);
	return [{ part: PART.right, steps: single(upDown(up), upDown([1, 2, 3, 1, 2, 3, 5])) }];
}

function blockTriads(roots: number[]): Voice[] {
	return [
		{ part: PART.right, beats: 2, steps: roots.map((r) => ({ pitches: triad(r), fingers: [1, 3, 5] })) }
	];
}

/** I–IV–V–I in C with close-position right hand and left-hand roots. */
function cadenceC(): Voice[] {
	const rh: Step[] = [
		{ pitches: [60, 64, 67], fingers: [1, 3, 5] },
		{ pitches: [60, 65, 69], fingers: [1, 3, 5] },
		{ pitches: [59, 62, 67], fingers: [1, 2, 5] },
		{ pitches: [60, 64, 67], fingers: [1, 3, 5] }
	];
	return [
		{ part: PART.right, beats: 2, steps: rh },
		{ part: PART.left, beats: 2, steps: single([48, 53, 55, 48], [5, 2, 1, 5]) }
	];
}

const C = TONIC.C;
const ex = (
	id: string,
	title: string,
	category: Category,
	level: Exercise['level'],
	hands: Hands,
	make: () => Voice[],
	key = 'C'
): Exercise => ({
	id: `ex-${id}`,
	title,
	category,
	level,
	hands,
	build: () => toScore(`ex-${id}`, title, level, make(), key)
});

export const EXERCISES: Exercise[] = [
	ex('five-c-rh', 'C position, right hand', 'fiveFinger', 1, 'right', () => fiveFinger('C', 'right')),
	ex('five-c-lh', 'C position, left hand', 'fiveFinger', 1, 'left', () => fiveFinger('C', 'left')),
	ex('five-c-both', 'C position, hands together', 'fiveFinger', 1, 'both', () => fiveFinger('C', 'both')),
	ex(
		'five-g-both',
		'G position, hands together',
		'fiveFinger',
		2,
		'both',
		() => fiveFinger('G', 'both'),
		'G'
	),

	ex('scale-c-rh', 'C major, right hand', 'scales', 1, 'right', () => scale('C', 'right', 1)),
	ex('scale-c-lh', 'C major, left hand', 'scales', 1, 'left', () => scale('C', 'left', 1)),
	ex('scale-g-both', 'G major, hands together', 'scales', 2, 'both', () => scale('G', 'both', 1), 'G'),
	ex('scale-f-rh', 'F major, right hand', 'scales', 2, 'right', () => scale('F', 'right', 1), 'F'),
	ex('scale-am-rh', 'A minor, right hand', 'scales', 2, 'right', () => scale('A', 'right', 1, true), 'Am'),
	ex('scale-c-2oct-both', 'C major, 2 octaves, hands together', 'scales', 3, 'both', () =>
		scale('C', 'both', 2)
	),

	ex('broken-cfg-rh', 'Broken chords C–F–G, right hand', 'arpeggios', 2, 'right', () =>
		brokenChords([C, C + 5, C + 7], 'right')
	),
	ex('broken-cfg-lh', 'Broken chords C–F–G, left hand', 'arpeggios', 2, 'left', () =>
		brokenChords([C, C + 5, C + 7], 'left')
	),
	ex('arp-c-2oct-rh', 'C major arpeggio, 2 octaves', 'arpeggios', 3, 'right', () => arpeggio(C)),

	ex('triads-cfg-rh', 'Triads C–F–G–C, right hand', 'chords', 2, 'right', () =>
		blockTriads([C, C + 5, C + 7, C])
	),
	ex('cadence-c-both', 'I–IV–V–I in C, hands together', 'chords', 3, 'both', cadenceC)
];

export const exerciseById = (id: string) => EXERCISES.find((e) => e.id === id);
export const isExercise = (id: string) => id.startsWith('ex-');
