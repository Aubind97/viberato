import { describe, expect, it } from 'vite-plus/test';
import { EXERCISES, exerciseById, scalePitches } from './exercises';
import { prepare } from './prepare';
import { PART } from './score';

const build = (id: string) => exerciseById(`ex-${id}`)!.build();

describe('exercises', () => {
	it('have unique ids and build playable scores with a finger on every note', () => {
		expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
		for (const e of EXERCISES) {
			const s = e.build();
			expect(s.id).toBe(e.id);
			expect(s.notes.length).toBeGreaterThan(0);
			for (const n of s.notes) expect(n.finger, `${e.id} @${n.tick}`).toBeOneOf([1, 2, 3, 4, 5]);
			const parts = new Set(s.notes.map((n) => n.part));
			expect(parts.has(PART.right)).toBe(e.hands !== 'left');
			expect(parts.has(PART.left)).toBe(e.hands !== 'right');
			expect(prepare(s).duration).toBeGreaterThan(0);
		}
	});

	it('builds scales from the right degrees', () => {
		expect(scalePitches(60, false, 1)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
		expect(scalePitches(69, true, 1)).toEqual([69, 71, 72, 74, 76, 77, 79, 81]);
	});

	it('plays scales up and down with the reversed fingering', () => {
		const rh = build('scale-c-rh').notes;
		expect(rh.map((n) => n.pitch)).toEqual([60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60]);
		expect(rh.map((n) => n.finger)).toEqual([1, 2, 3, 1, 2, 3, 4, 5, 4, 3, 2, 1, 3, 2, 1]);
	});

	it('puts the 4th finger on B♭ in F major', () => {
		const bFlat = build('scale-f-rh').notes.find((n) => n.pitch === 70);
		expect(bFlat?.finger).toBe(4);
	});

	it('plays the left hand an octave below, in time with the right', () => {
		const s = build('scale-c-2oct-both');
		const first = s.notes.filter((n) => n.tick === 0);
		expect(first.map((n) => [n.pitch, n.part, n.finger])).toEqual([
			[48, PART.left, 5],
			[60, PART.right, 1]
		]);
	});
});
