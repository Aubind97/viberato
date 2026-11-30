import { decodeControls, decodeNotes, fromBase64, toBase64 } from './codec';
import { SCHEMA_VERSION, type ScoreMeta } from './score';

/** A score as persisted: metadata plus the two gzipped column blobs. */
export interface StoredScore extends ScoreMeta {
	notes: Uint8Array;
	controls: Uint8Array;
}

type ExportedScore = ScoreMeta & { notes: string; controls: string };

export interface LibraryFile {
	format: 'viberato-library';
	schemaVersion: number;
	exportedAt: number;
	scores: ExportedScore[];
	settings?: Record<string, unknown>;
}

export function toLibraryFile(scores: StoredScore[], settings?: Record<string, unknown>): LibraryFile {
	return {
		format: 'viberato-library',
		schemaVersion: SCHEMA_VERSION,
		exportedAt: Date.now(),
		scores: scores.map((s) => ({ ...s, notes: toBase64(s.notes), controls: toBase64(s.controls) })),
		settings
	};
}

const isStr = (v: unknown) => typeof v === 'string';
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isArr = Array.isArray;

/** Strict validation at the trust boundary: blobs are decoded too, so a corrupt file fails here, not later. */
export async function parseLibraryFile(
	text: string
): Promise<{ scores: StoredScore[]; settings?: Record<string, unknown> }> {
	let data: LibraryFile;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error('Not a JSON file');
	}
	if (data?.format !== 'viberato-library') throw new Error('Not a viberato library file');
	if (!isNum(data.schemaVersion) || data.schemaVersion > SCHEMA_VERSION)
		throw new Error(`Unsupported library version ${data.schemaVersion}`);
	if (!isArr(data.scores)) throw new Error('Missing scores');

	const scores: StoredScore[] = [];
	for (const s of data.scores) {
		const ok =
			isStr(s?.id) &&
			isStr(s.title) &&
			isStr(s.composer) &&
			isNum(s.ppq) &&
			s.ppq > 0 &&
			isNum(s.createdAt) &&
			isNum(s.updatedAt) &&
			isNum(s.difficulty) &&
			[s.tracks, s.tempos, s.timeSignatures, s.keySignatures, s.sections].every(isArr) &&
			isStr(s.notes) &&
			isStr(s.controls);
		if (!ok) throw new Error(`Invalid score "${s?.title ?? s?.id ?? '?'}"`);
		const stored = { ...s, notes: fromBase64(s.notes), controls: fromBase64(s.controls) };
		try {
			await decodeNotes(stored.notes);
			await decodeControls(stored.controls);
		} catch {
			throw new Error(`Corrupt notes in "${s.title}"`);
		}
		scores.push(stored);
	}
	const settings = data.settings && typeof data.settings === 'object' ? data.settings : undefined;
	return { scores, settings };
}

export interface MergePlan {
	added: StoredScore[];
	updated: StoredScore[];
	skipped: StoredScore[];
}

/** Last-writer-wins by updatedAt; deletions are tombstones, so a newer delete wins too. Same rule as a future sync. */
export function planMerge(local: Pick<ScoreMeta, 'id' | 'updatedAt'>[], incoming: StoredScore[]): MergePlan {
	const byId = new Map(local.map((s) => [s.id, s.updatedAt]));
	const plan: MergePlan = { added: [], updated: [], skipped: [] };
	for (const s of incoming) {
		const mine = byId.get(s.id);
		if (mine === undefined) plan.added.push(s);
		else if (s.updatedAt > mine) plan.updated.push(s);
		else plan.skipped.push(s);
	}
	return plan;
}
