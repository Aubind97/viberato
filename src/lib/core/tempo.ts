import type { Tempo, TimeSignature } from './score';

export interface TempoMap {
	toSeconds(tick: number): number;
	toTick(seconds: number): number;
	bpmAt(tick: number): number;
}

export function tempoMap(ppq: number, tempos: Tempo[]): TempoMap {
	const segs = (tempos.length ? [...tempos] : [{ tick: 0, bpm: 120 }]).sort((a, b) => a.tick - b.tick);
	if (segs[0].tick > 0) segs.unshift({ tick: 0, bpm: segs[0].bpm });
	const starts: number[] = [0];
	for (let i = 1; i < segs.length; i++) {
		const prev = segs[i - 1];
		starts.push(starts[i - 1] + ((segs[i].tick - prev.tick) / ppq) * (60 / prev.bpm));
	}
	const find = (pred: (i: number) => boolean) => {
		let lo = 0;
		let hi = segs.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (pred(mid)) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	};
	return {
		toSeconds(tick) {
			const i = find((m) => segs[m].tick <= tick);
			return starts[i] + ((tick - segs[i].tick) / ppq) * (60 / segs[i].bpm);
		},
		toTick(seconds) {
			const i = find((m) => starts[m] <= seconds);
			return segs[i].tick + ((seconds - starts[i]) * segs[i].bpm * ppq) / 60;
		},
		bpmAt(tick) {
			return segs[find((m) => segs[m].tick <= tick)].bpm;
		}
	};
}

export interface Bar {
	tick: number;
	index: number;
	numerator: number;
	denominator: number;
	beatTicks: number;
}

/** Bars from tick 0 to `end`, honouring time-signature changes (a change restarts the bar grid). */
export function bars(ppq: number, signatures: TimeSignature[], end: number): Bar[] {
	const sigs = (signatures.length ? [...signatures] : [{ tick: 0, numerator: 4, denominator: 4 }]).sort(
		(a, b) => a.tick - b.tick
	);
	if (sigs[0].tick > 0) sigs.unshift({ ...sigs[0], tick: 0 });
	const out: Bar[] = [];
	for (let s = 0; s < sigs.length; s++) {
		const { numerator, denominator } = sigs[s];
		const beatTicks = (ppq * 4) / denominator;
		const barTicks = beatTicks * numerator;
		const stop = s + 1 < sigs.length ? sigs[s + 1].tick : end;
		for (let t = sigs[s].tick; t < stop || (out.length === 0 && t === 0); t += barTicks) {
			out.push({ tick: t, index: out.length, numerator, denominator, beatTicks });
			if (barTicks <= 0) break;
		}
	}
	return out;
}
