import { CC, endTick, type Score } from './score';
import { bars, tempoMap, type TempoMap } from './tempo';

/** A note in seconds, ready for the engine. `soundEnd` includes the sustain pedal. */
export interface PlayNote {
	index: number;
	start: number;
	end: number;
	soundEnd: number;
	pitch: number;
	velocity: number;
	part: number;
	finger?: number;
}

export interface Pedal {
	start: number;
	end: number;
}

export interface Beat {
	time: number;
	bar: boolean;
	barIndex: number;
}

export interface Prepared {
	notes: PlayNote[];
	duration: number;
	/** Longest note, to find notes still sounding at a given time. */
	maxDuration: number;
	beats: Beat[];
	sustain: Pedal[];
	soft: Pedal[];
	map: TempoMap;
	minPitch: number;
	maxPitch: number;
}

const PEDAL_DOWN = 64;

function pedalIntervals(score: Score, controller: number, map: TempoMap, end: number): Pedal[] {
	const out: Pedal[] = [];
	let downAt: number | null = null;
	for (const c of score.controls.filter((c) => c.controller === controller).sort((a, b) => a.tick - b.tick)) {
		const t = map.toSeconds(c.tick);
		if (c.value >= PEDAL_DOWN && downAt === null) downAt = t;
		else if (c.value < PEDAL_DOWN && downAt !== null) {
			out.push({ start: downAt, end: t });
			downAt = null;
		}
	}
	if (downAt !== null) out.push({ start: downAt, end });
	return out;
}

/** Converts ticks to seconds once per load, so nothing at runtime touches ticks. */
export function prepare(score: Score): Prepared {
	const map = tempoMap(score.ppq, score.tempos);
	const lastTick = endTick(score);
	const duration = map.toSeconds(lastTick);
	const sustain = pedalIntervals(score, CC.sustain, map, duration);
	const soft = pedalIntervals(score, CC.soft, map, duration);

	const notes = score.notes
		.map((n, index) => {
			const start = map.toSeconds(n.tick);
			const end = map.toSeconds(n.tick + n.durationTicks);
			return {
				index,
				start,
				end,
				soundEnd: end,
				pitch: n.pitch,
				velocity: n.velocity,
				part: n.part,
				finger: n.finger
			};
		})
		.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
	for (const n of notes) {
		const pedal = sustain.find((s) => s.start <= n.end && s.end >= n.end);
		if (pedal) n.soundEnd = pedal.end;
	}

	const beats: Beat[] = [];
	for (const b of bars(score.ppq, score.timeSignatures, lastTick)) {
		for (let i = 0; i < b.numerator; i++) {
			const tick = b.tick + i * b.beatTicks;
			if (tick > lastTick) break;
			beats.push({ time: map.toSeconds(tick), bar: i === 0, barIndex: b.index });
		}
	}

	const pitches = notes.map((n) => n.pitch);
	return {
		notes,
		duration,
		maxDuration: notes.reduce((m, n) => Math.max(m, n.end - n.start), 0),
		beats,
		sustain,
		soft,
		map,
		minPitch: pitches.length ? Math.min(...pitches) : 60,
		maxPitch: pitches.length ? Math.max(...pitches) : 72
	};
}

/** Index of the first item with at(item) >= t, items sorted by at(). Defaults to note start. */
export function lowerBound<T>(items: T[], t: number, at = (x: T) => (x as { start: number }).start): number {
	let lo = 0;
	let hi = items.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (at(items[mid]) < t) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}
