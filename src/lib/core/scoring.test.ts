import { describe, expect, it } from 'vite-plus/test';
import type { PlayNote } from './prepare';
import { COMBO_STEP, ScoreKeeper } from './scoring';

const note = (start: number, pitch = 60, index = 0): PlayNote => ({
	index,
	start,
	end: start + 0.5,
	soundEnd: start + 0.5,
	pitch,
	velocity: 80,
	part: 2
});
const keeper = (notes: PlayNote[]) => {
	const k = new ScoreKeeper(notes, () => 0.2);
	k.reset(0);
	return k;
};

describe('ScoreKeeper', () => {
	it('grades by timing offset', () => {
		const k = keeper([note(1), note(2), note(3)]);
		expect(k.noteOn(60, 1.02)).toBe('perfect');
		expect(k.noteOn(60, 2.1)).toBe('good');
		expect(k.noteOn(60, 2.85)).toBe('ok');
		expect(k.stats).toMatchObject({ score: 210, hits: 3, combo: 3, mastery: 1 });
	});

	it('counts wrong notes and misses, breaking the combo', () => {
		const k = keeper([note(1), note(2), note(3)]);
		k.noteOn(60, 1);
		expect(k.noteOn(61, 1.5)).toBe('wrong');
		expect(k.stats.combo).toBe(0);
		k.update(2.5);
		expect(k.stats).toMatchObject({ hits: 1, misses: 1, wrong: 1, last: 'miss', mastery: 0.5 });
	});

	it('hits a note only once', () => {
		const k = keeper([note(1)]);
		k.noteOn(60, 1);
		expect(k.noteOn(60, 1.05)).toBe('wrong');
	});

	it('raises the multiplier every combo step, capped at x4', () => {
		const notes = Array.from({ length: COMBO_STEP * 5 }, (_, i) => note(i + 1, 60, i));
		const k = keeper(notes);
		for (const n of notes.slice(0, COMBO_STEP)) k.noteOn(60, n.start);
		expect(k.stats.multiplier).toBe(2);
		for (const n of notes.slice(COMBO_STEP)) k.noteOn(60, n.start);
		expect(k.stats.multiplier).toBe(4);
		expect(k.stats.maxCombo).toBe(COMBO_STEP * 5);
	});

	it('closes a run: unplayed notes before the end are misses', () => {
		const k = keeper([note(1), note(2), note(5)]);
		k.noteOn(60, 1);
		k.update(2.05, true);
		expect(k.stats).toMatchObject({ hits: 1, misses: 1 });
	});

	it('reset starts from the given time', () => {
		const k = keeper([note(1), note(2)]);
		k.reset(1.5);
		k.update(3, true);
		expect(k.stats.misses).toBe(1);
	});
});
