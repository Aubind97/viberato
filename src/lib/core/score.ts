export const SCHEMA_VERSION = 1;

/** Which part plays a note. Piano maps 1/2 to left/right; other instruments may reuse the values. */
export const PART = { ignore: 0, left: 1, right: 2 } as const;
export type Part = (typeof PART)[keyof typeof PART];

export const CC = { sustain: 64, sostenuto: 66, soft: 67 } as const;

export interface Note {
	tick: number;
	durationTicks: number;
	pitch: number;
	velocity: number; // 0..127
	part: number;
	track: number;
	/** 1 (thumb)–5; only generated exercises carry it, it is not stored. */
	finger?: number;
}

export interface Control {
	tick: number;
	controller: number;
	value: number; // 0..127
	track: number;
}

export interface Tempo {
	tick: number;
	bpm: number;
}

export interface TimeSignature {
	tick: number;
	numerator: number;
	denominator: number;
}

export interface KeySignature {
	tick: number;
	key: string;
	scale: string;
}

export interface Track {
	name: string;
	instrument: string;
	channel: number;
}

export interface Section {
	id: string;
	name: string;
	startTick: number;
	endTick: number;
}

export interface ScoreMeta {
	id: string;
	title: string;
	composer: string;
	difficulty: number; // 0 = unset, 1..5
	ppq: number;
	tracks: Track[];
	tempos: Tempo[];
	timeSignatures: TimeSignature[];
	keySignatures: KeySignature[];
	sections: Section[];
	/** Derived on save, for lists that should not decode notes. */
	stats?: { notes: number; duration: number };
	createdAt: number;
	updatedAt: number;
	deletedAt?: number;
	schemaVersion: number;
}

export interface Score extends ScoreMeta {
	notes: Note[];
	controls: Control[];
}

export function endTick(score: Pick<Score, 'notes' | 'controls'>): number {
	let end = 0;
	for (const n of score.notes) end = Math.max(end, n.tick + n.durationTicks);
	for (const c of score.controls) end = Math.max(end, c.tick);
	return end;
}

/** Crockford-base32 ULID: sortable, generated on device, safe for later sync. */
export function ulid(now = Date.now()): string {
	const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
	let time = '';
	for (let i = 0, t = now; i < 10; i++, t = Math.floor(t / 32)) time = A[t % 32] + time;
	const rand = crypto.getRandomValues(new Uint8Array(16));
	let r = '';
	for (const b of rand) r += A[b % 32];
	return time + r;
}
