import { describe, expect, it } from 'vite-plus/test';
import { exerciseById } from './exercises';
import { fifths, notation, spell, type NoteEvent } from './notation';
import { PART, SCHEMA_VERSION, type Note, type Score } from './score';

const Q = 480;
const score = (notes: Partial<Note>[], extra: Partial<Score> = {}): Score => ({
	id: 'a',
	title: 't',
	composer: '',
	difficulty: 0,
	ppq: Q,
	tracks: [],
	tempos: [{ tick: 0, bpm: 60 }],
	timeSignatures: [],
	keySignatures: [],
	sections: [],
	controls: [],
	createdAt: 0,
	updatedAt: 0,
	schemaVersion: SCHEMA_VERSION,
	notes: notes.map((n) => ({
		tick: 0,
		durationTicks: Q,
		pitch: 72,
		velocity: 80,
		part: PART.right,
		track: 0,
		...n
	})),
	...extra
});
const written = (events: NoteEvent[]) =>
	events.map(
		(e) => `${e.rest ? 'r' : e.keys.join('+')}:${e.duration}${'.'.repeat(e.dots)}${e.tie ? '~' : ''}`
	);

describe('notation', () => {
	it('fills gaps with rests and snaps to the 16th grid', () => {
		const n = notation(score([{ tick: Q + 7, durationTicks: Q - 20 }]));
		expect(n.measures).toHaveLength(1);
		expect(written(n.measures[0].staves[0][0])).toEqual(['r:q', 'c/5:q', 'r:h']);
		expect(written(n.measures[0].staves[1][0])).toEqual(['r:w']);
	});

	it('ties a note across the barline and writes dotted values', () => {
		const n = notation(score([{ tick: 2 * Q, durationTicks: 3 * Q }]));
		expect(written(n.measures[0].staves[0][0])).toEqual(['r:h', 'c/5:h~']);
		expect(written(n.measures[1].staves[0][0])).toEqual(['c/5:q', 'r:h.']);
		expect(n.measures[1].staves[0][0][0].indices).toEqual([]);
		expect(n.measures[0].staves[0][0][1].indices).toEqual([0]);
	});

	it('splits values that do not start on their beat', () => {
		const n = notation(score([{ tick: Q / 2, durationTicks: Q * 1.5 }]));
		expect(written(n.measures[0].staves[0][0])).toEqual(['r:8', 'c/5:8~', 'c/5:q', 'r:h']);
	});

	it('groups chords and moves held notes to a second voice', () => {
		const n = notation(
			score([
				{ tick: 0, pitch: 64 },
				{ tick: 0, pitch: 60, durationTicks: 4 * Q },
				{ tick: Q, pitch: 67 },
				{ tick: 2 * Q, pitch: 71, durationTicks: 2 * Q },
				{ tick: 2 * Q, pitch: 74, durationTicks: 2 * Q }
			])
		);
		const [v1, v2] = n.measures[0].staves[0];
		expect(written(v1)).toEqual(['e/4:q', 'g/4:q', 'b/4+d/5:h']);
		expect(written(v2)).toEqual(['c/4:w']);
	});

	it('cuts legato overlaps instead of adding a voice', () => {
		const n = notation(
			score([
				{ tick: 0, durationTicks: Q + 60 },
				{ tick: Q, pitch: 74 }
			])
		);
		expect(n.measures[0].staves[0]).toHaveLength(1);
		expect(written(n.measures[0].staves[0][0]).slice(0, 2)).toEqual(['c/5:q', 'd/5:q']);
	});

	it('puts the left hand on the bass staff and skips ignored notes', () => {
		const n = notation(
			score([
				{ pitch: 48, part: PART.left },
				{ pitch: 90, part: PART.ignore }
			])
		);
		expect(written(n.measures[0].staves[1][0])).toEqual(['c/3:q', 'r:h.']);
		expect(written(n.measures[0].staves[0][0])).toEqual(['r:w']);
	});

	it('follows time signatures', () => {
		const n = notation(
			score([{ tick: 3 * Q }], { timeSignatures: [{ tick: 0, numerator: 3, denominator: 4 }] })
		);
		expect(n.measures.map((m) => m.ticks)).toEqual([3 * Q, 3 * Q]);
		expect(written(n.measures[0].staves[0][0])).toEqual(['r:h.']);
	});

	it('spells with sharps or flats from the key signature', () => {
		expect(fifths('F')).toBe(-1);
		expect(fifths('G')).toBe(1);
		expect(fifths('A', 'minor')).toBe(0);
		expect(fifths('D', 'minor')).toBe(-1);
		expect(spell(70, -1)).toBe('bb/4');
		expect(spell(66, 1)).toBe('f#/4');
		expect(notation(exerciseById('ex-scale-f-rh')!.build()).key).toBe('F');
	});

	it('keeps exercise fingering and every note index', () => {
		const s = exerciseById('ex-scale-c-2oct-both')!.build();
		const n = notation(s);
		const events = n.measures.flatMap((m) => m.staves.flat(2));
		expect(events.flatMap((e) => e.indices).sort((a, b) => a - b)).toEqual(s.notes.map((_, i) => i));
		const first = events.find((e) => e.indices.includes(0))!;
		expect(first.fingers).toEqual([s.notes[0].finger]);
	});
});
