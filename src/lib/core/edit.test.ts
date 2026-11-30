import { describe, expect, it } from 'vite-plus/test';
import { History, quantize, setTempoAt, snapTick, splitAt } from './edit';
import { PART, SCHEMA_VERSION, type Score } from './score';

const score = (): Score => ({
	id: 'a',
	title: 't',
	composer: '',
	difficulty: 0,
	ppq: 480,
	tracks: [],
	tempos: [],
	timeSignatures: [{ tick: 0, numerator: 3, denominator: 4 }],
	keySignatures: [],
	sections: [],
	controls: [],
	createdAt: 0,
	updatedAt: 0,
	schemaVersion: SCHEMA_VERSION,
	notes: [
		{ tick: 130, durationTicks: 350, pitch: 50, velocity: 80, part: PART.right, track: 0 },
		{ tick: 1000, durationTicks: 100, pitch: 70, velocity: 80, part: PART.left, track: 0 }
	]
});

describe('edit', () => {
	it('snaps to grid and to bars', () => {
		const s = score();
		expect(snapTick(s, '1/8', 130)).toBe(240);
		expect(snapTick(s, '1/8t', 170)).toBe(160);
		expect(snapTick(s, 'bar', 1000)).toBe(1440);
		expect(snapTick(s, 'off', 13.4)).toBe(13);
	});

	it('quantizes starts and optionally lengths', () => {
		const s = score();
		quantize(s, [0], '1/4', false);
		expect(s.notes[0]).toMatchObject({ tick: 0, durationTicks: 480 });
		const s2 = score();
		quantize(s2, [1], '1/4', true);
		expect(s2.notes[1]).toMatchObject({ tick: 960, durationTicks: 480 });
	});

	it('splits hands at a key', () => {
		const s = score();
		splitAt(s, [0, 1], 60);
		expect(s.notes.map((n) => n.part)).toEqual([PART.left, PART.right]);
	});

	it('upserts tempo changes sorted', () => {
		const s = score();
		setTempoAt(s, 960, 90);
		setTempoAt(s, 0, 120);
		setTempoAt(s, 960, 100);
		expect(s.tempos).toEqual([
			{ tick: 0, bpm: 120 },
			{ tick: 960, bpm: 100 }
		]);
	});

	it('undoes and redoes', () => {
		const s = score();
		const h = new History(s);
		h.checkpoint();
		s.notes[0].pitch = 99;
		expect(h.undo()).toBe(true);
		expect(s.notes[0].pitch).toBe(50);
		expect(h.redo()).toBe(true);
		expect(s.notes[0].pitch).toBe(99);
		expect(h.redo()).toBe(false);
	});
});
