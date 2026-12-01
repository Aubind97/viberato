import { describe, expect, it } from 'vite-plus/test';
import { addDays, pieceHeat, practiceStats, type PracticeEntry } from './stats';

const e = (day: string, scoreId: string, seconds: number, score: number | null = null): PracticeEntry => ({
	id: `${day}${scoreId}${seconds}`,
	scoreId,
	day,
	startedAt: Date.parse(day),
	seconds,
	mode: score === null ? 'wait' : 'playAlong',
	speed: 1,
	score,
	maxCombo: score && score / 10,
	mastery: score && 0.5
});

describe('practiceStats', () => {
	it('sums days and pieces, most played first, best scores kept', () => {
		const s = practiceStats(
			[e('2026-11-30', 'a', 60, 100), e('2026-11-30', 'b', 300), e('2026-12-01', 'a', 60, 500)],
			'2026-12-01'
		);
		expect(s.days.get('2026-11-30')).toBe(360);
		expect(s.seconds).toBe(420);
		expect(s.pieces.map((p) => p.scoreId)).toEqual(['b', 'a']);
		expect(s.pieces[1]).toMatchObject({ sessions: 2, bestScore: 500, maxCombo: 50, bestMastery: 0.5 });
		expect(s.pieces[0].bestScore).toBeNull();
	});

	it('counts the streak up to today or yesterday', () => {
		const days = ['2026-11-28', '2026-11-29', '2026-11-30'].map((d) => e(d, 'a', 60));
		expect(practiceStats(days, '2026-12-01').streak).toBe(3);
		expect(practiceStats(days, '2026-12-02').streak).toBe(0);
		expect(practiceStats([...days, e('2026-12-01', 'a', 1)], '2026-12-01').streak).toBe(4);
	});

	it('steps days across month ends', () => {
		expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
		expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
	});
});

describe('pieceHeat', () => {
	it('adds up one piece’s bar results since a day', () => {
		const bars = (b: [number, number, number][]) => b;
		const entries = [
			{ ...e('2026-10-01', 'a', 60), bars: bars([[0, 1, 1]]) },
			{
				...e('2026-11-20', 'a', 60),
				bars: bars([
					[0, 1, 2],
					[3, 0, 1]
				])
			},
			{ ...e('2026-11-25', 'a', 60), bars: bars([[0, 2, 2]]) },
			{ ...e('2026-11-25', 'b', 60), bars: bars([[0, 0, 5]]) },
			e('2026-11-26', 'a', 60)
		];
		expect([...pieceHeat(entries, 'a', '2026-11-01')]).toEqual([
			[0, [3, 4]],
			[3, [0, 1]]
		]);
	});
});
