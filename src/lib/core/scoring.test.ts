import { describe, expect, it } from 'vite-plus/test';
import type { PlayNote } from './prepare';
import { COMBO_STEP, ScoreKeeper, WAIT_POINTS, WaitScorer, barCounts, barHeat, stars } from './scoring';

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

	it('wait mode: clean chords build the combo, chords after a mistake score less', () => {
		const w = new WaitScorer();
		expect(w.chord(true, 1)).toBe('perfect');
		expect(w.wrong(1.5)).toBe('wrong');
		expect(w.chord(false, 2)).toBe('ok');
		expect(w.marks).toEqual([
			{ time: 1, ok: true },
			{ time: 1.5, ok: false },
			{ time: 2, ok: false }
		]);
		expect(w.stats).toMatchObject({
			score: WAIT_POINTS.clean - WAIT_POINTS.wrong + WAIT_POINTS.fixed,
			hits: 1,
			misses: 1,
			wrong: 1,
			combo: 0,
			maxCombo: 1,
			mastery: 0.5
		});
		w.reset();
		expect(w.marks).toEqual([]);
		w.wrong(0);
		expect(w.stats.score).toBe(0);
		for (let i = 0; i < COMBO_STEP; i++) w.chord(true, i);
		expect(w.stats.multiplier).toBe(2);
	});

	it('logs each judgement and shades bars by their share of good ones', () => {
		const k = keeper([note(1), note(2), note(5)]);
		k.noteOn(60, 1);
		k.noteOn(61, 1.5);
		k.update(5.5, true);
		expect(k.marks).toEqual([
			{ time: 1, ok: true },
			{ time: 1.5, ok: false },
			{ time: 2, ok: false },
			{ time: 5, ok: false }
		]);
		const counts = barCounts(k.marks, [0, 4, 8]);
		expect([...counts]).toEqual([
			[0, [1, 3]],
			[1, [0, 1]]
		]);
		expect(barHeat(counts, [0, 4, 8], 10)).toEqual([
			{ start: 0, end: 4, value: 1 / 3 },
			{ start: 4, end: 8, value: 0 }
		]);
	});

	it('earns up to five stars from accuracy', () => {
		expect([0, 0.49, 0.5, 0.7, 0.85, 0.95, 0.97, 1].map(stars)).toEqual([0, 0, 1, 2, 3, 4, 5, 5]);
	});

	it('reset starts from the given time', () => {
		const k = keeper([note(1), note(2)]);
		k.reset(1.5);
		k.update(3, true);
		expect(k.stats.misses).toBe(1);
	});
});
