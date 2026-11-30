import { describe, expect, it } from 'vite-plus/test';
import { guessHands } from './hands';
import { PART, type Note } from './score';

const n = (tick: number, pitch: number): Note => ({
	tick,
	durationTicks: 240,
	pitch,
	velocity: 80,
	part: 0,
	track: 0
});
const parts = (ns: Note[]) => ns.map((x) => (x.part === PART.left ? 'L' : 'R')).join('');

describe('guessHands', () => {
	it('splits chords at the widest gap, even above middle C', () => {
		// Left hand chord 60-64 under a right-hand melody 76.
		const ns = [n(0, 60), n(0, 64), n(0, 76)];
		guessHands(ns);
		expect(parts(ns)).toBe('LLR');
	});

	it('keeps a climbing bass line in the left hand', () => {
		const ns = [n(0, 43), n(0, 79), n(480, 55), n(960, 62), n(960, 81), n(1440, 64)];
		guessHands(ns);
		expect(parts(ns)).toBe('LRLLRL');
	});

	it('keeps a melody dipping below middle C in the right hand', () => {
		const ns = [n(0, 40), n(0, 67), n(480, 62), n(960, 59), n(1440, 41)];
		guessHands(ns);
		expect(parts(ns)).toBe('LRRRL');
	});

	it('gives a close chord to one hand', () => {
		const ns = [n(0, 72), n(0, 76), n(0, 79)];
		guessHands(ns);
		expect(parts(ns)).toBe('RRR');
	});
});
