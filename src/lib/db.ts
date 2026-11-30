import Dexie, { type EntityTable } from 'dexie';
import { decodeControls, decodeNotes, encodeControls, encodeNotes } from './core/codec';
import type { StoredScore } from './core/library';
import { endTick, type Score } from './core/score';
import { tempoMap } from './core/tempo';

export interface DeviceProfile {
	name: string;
	range: [number, number] | null;
	playMyNotes: boolean;
}

/** Device-local: where you left off. Not exported, not part of a score's updatedAt. */
export interface Progress {
	scoreId: string;
	openedAt: number;
	position: number;
}

export interface Setting {
	key: string;
	value: unknown;
}

export const db = new Dexie('viberato') as Dexie & {
	scores: EntityTable<StoredScore, 'id'>;
	devices: EntityTable<DeviceProfile, 'name'>;
	settings: EntityTable<Setting, 'key'>;
	progress: EntityTable<Progress, 'scoreId'>;
};

db.version(1).stores({
	scores: 'id, updatedAt',
	devices: 'name',
	settings: 'key',
	progress: 'scoreId, openedAt'
});

/** Deletes the whole database and the saved theme (the log is kept), then restarts the app. */
export async function wipeLocalData(): Promise<void> {
	await db.delete();
	localStorage.removeItem('viberato:theme');
	location.reload();
}

export async function saveScore(score: Score, touch = true): Promise<void> {
	const { notes, controls, ...meta } = score;
	if (touch) meta.updatedAt = Date.now();
	meta.stats = { notes: notes.length, duration: tempoMap(meta.ppq, meta.tempos).toSeconds(endTick(score)) };
	await db.scores.put({ ...meta, notes: await encodeNotes(notes), controls: await encodeControls(controls) });
	score.updatedAt = meta.updatedAt;
}

export async function loadScore(id: string): Promise<Score | null> {
	const s = await db.scores.get(id);
	if (!s || s.deletedAt) return null;
	return { ...s, notes: await decodeNotes(s.notes), controls: await decodeControls(s.controls) };
}

/** Soft delete: a tombstone that wins merges and a future sync. */
export async function deleteScore(id: string): Promise<void> {
	const now = Date.now();
	const empty = await encodeNotes([]);
	await db.scores.update(id, {
		deletedAt: now,
		updatedAt: now,
		notes: empty,
		controls: await encodeControls([])
	});
	await db.progress.delete(id);
}

export const liveScores = () =>
	db.scores
		.orderBy('updatedAt')
		.reverse()
		.filter((s) => !s.deletedAt)
		.toArray();
