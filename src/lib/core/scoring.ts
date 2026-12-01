import type { PlayNote } from './prepare';

/** Fraction of the timing window → grade. Tunable. */
export const GRADES = [
	{ grade: 'perfect', within: 0.25, points: 100 },
	{ grade: 'good', within: 0.6, points: 70 },
	{ grade: 'ok', within: 1, points: 40 }
] as const;
export type Grade = (typeof GRADES)[number]['grade'] | 'miss' | 'wrong';

export const COMBO_STEP = 16;

/** One judgement in song time, for the end-of-run heat map. */
export interface Mark {
	time: number;
	ok: boolean;
}
export const MAX_MULTIPLIER = 4;

export interface RunStats {
	score: number;
	combo: number;
	maxCombo: number;
	multiplier: number;
	hits: number;
	misses: number;
	wrong: number;
	/** Hit notes / judged notes, 0–1. */
	mastery: number;
	last: Grade | null;
}

/**
 * Rocksmith-style play-along scoring. Pure: the engine feeds it note-ons and song time.
 * `notes` are the practised notes, sorted by start; `window(t)` is the timing tolerance in seconds.
 */
export class ScoreKeeper {
	private next = 0;
	private hit = new Set<PlayNote>();
	stats: RunStats = ScoreKeeper.empty();
	marks: Mark[] = [];

	constructor(
		private notes: PlayNote[],
		private window: (t: number) => number
	) {}

	static empty(): RunStats {
		return {
			score: 0,
			combo: 0,
			maxCombo: 0,
			multiplier: 1,
			hits: 0,
			misses: 0,
			wrong: 0,
			mastery: 0,
			last: null
		};
	}

	/** Starts a new run at `t`. */
	reset(t: number) {
		this.next = this.notes.findIndex((n) => n.start >= t - 1e-6);
		if (this.next < 0) this.next = this.notes.length;
		this.hit.clear();
		this.stats = ScoreKeeper.empty();
		this.marks = [];
	}

	noteOn(pitch: number, t: number): Grade {
		const w = this.window(t);
		let best: PlayNote | null = null;
		for (let i = this.next; i < this.notes.length && this.notes[i].start <= t + w; i++) {
			const n = this.notes[i];
			if (n.pitch !== pitch || this.hit.has(n) || Math.abs(n.start - t) > w) continue;
			if (!best || Math.abs(n.start - t) < Math.abs(best.start - t)) best = n;
		}
		const s = this.stats;
		if (!best) {
			this.marks.push({ time: t, ok: false });
			s.wrong++;
			s.combo = 0;
			return this.judged('wrong');
		}
		this.hit.add(best);
		this.marks.push({ time: best.start, ok: true });
		const off = Math.abs(best.start - t) / w;
		const g = GRADES.find((x) => off <= x.within) ?? GRADES[GRADES.length - 1];
		s.hits++;
		s.combo++;
		s.maxCombo = Math.max(s.maxCombo, s.combo);
		s.score += g.points * s.multiplier;
		return this.judged(g.grade);
	}

	/** Judges every note whose window closed before `t`; pass `final` to close the run at `t`. */
	update(t: number, final = false) {
		let missed = false;
		while (this.next < this.notes.length) {
			const n = this.notes[this.next];
			if (final ? n.start >= t : n.start + this.window(n.start) >= t) break;
			if (!this.hit.delete(n)) {
				this.marks.push({ time: n.start, ok: false });
				this.stats.misses++;
				this.stats.combo = 0;
				missed = true;
			}
			this.next++;
		}
		if (missed) this.judged('miss');
		else this.judged(this.stats.last);
	}

	private judged(g: Grade | null): Grade {
		return judge(this.stats, g);
	}
}

/** Updates the derived fields after a judgement. */
function judge(s: RunStats, g: Grade | null): Grade {
	s.last = g;
	s.multiplier = Math.min(MAX_MULTIPLIER, 1 + Math.floor(s.combo / COMBO_STEP));
	s.mastery = s.hits / Math.max(1, s.hits + s.misses);
	return g as Grade;
}

export const WAIT_POINTS = { clean: 100, fixed: 40, wrong: 20 } as const;

/**
 * Wait-mode scoring: no timing, the clock waits for you. A chord played with no wrong note
 * while it was awaited is clean (a hit); one played after a mistake still scores, but counts against mastery.
 */
export class WaitScorer {
	stats: RunStats = ScoreKeeper.empty();
	marks: Mark[] = [];

	reset() {
		this.stats = ScoreKeeper.empty();
		this.marks = [];
	}

	wrong(time: number): Grade {
		this.marks.push({ time, ok: false });
		const s = this.stats;
		s.wrong++;
		s.combo = 0;
		s.score = Math.max(0, s.score - WAIT_POINTS.wrong);
		return judge(s, 'wrong');
	}

	chord(clean: boolean, time: number): Grade {
		this.marks.push({ time, ok: clean });
		const s = this.stats;
		s.score += (clean ? WAIT_POINTS.clean : WAIT_POINTS.fixed) * s.multiplier;
		if (clean) {
			s.hits++;
			s.combo++;
			s.maxCombo = Math.max(s.maxCombo, s.combo);
		} else s.misses++;
		return judge(s, clean ? 'perfect' : 'ok');
	}
}

/** Judgements per bar (`bars` = bar start times): bar index → [ok, total]. */
export function barCounts(marks: Mark[], bars: number[]) {
	const out = new Map<number, [number, number]>();
	for (const m of marks) {
		const i = bars.findLastIndex((b) => b <= m.time + 1e-6);
		if (i < 0) continue;
		const c = out.get(i) ?? [0, 0];
		c[0] += m.ok ? 1 : 0;
		c[1]++;
		out.set(i, c);
	}
	return out;
}

export interface BarHeat {
	start: number;
	end: number;
	/** Share of good judgements, 0–1. */
	value: number;
}

/** Turns per-bar counts into time spans; bars nobody was judged in are left out. */
export function barHeat(counts: Map<number, [number, number]>, bars: number[], duration: number): BarHeat[] {
	return [...counts]
		.filter(([i, [, total]]) => i < bars.length && total > 0)
		.sort((a, b) => a[0] - b[0])
		.map(([i, [ok, total]]) => ({ start: bars[i], end: bars[i + 1] ?? duration, value: ok / total }));
}

/** Accuracy needed for each star, 1 to 5. */
export const STAR_THRESHOLDS = [0.5, 0.65, 0.8, 0.9, 0.97] as const;
export const stars = (mastery: number) => STAR_THRESHOLDS.filter((x) => mastery >= x).length;
