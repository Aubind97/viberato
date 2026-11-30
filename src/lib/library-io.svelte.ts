import { parseLibraryFile, planMerge, toLibraryFile, type MergePlan } from './core/library';
import { db } from './db';
import { download } from './import.svelte';
import { prefs, sanitizePrefs } from './prefs.svelte';

/** Exports everything, tombstones included, so deletions propagate on merge. */
export async function exportLibrary() {
	const scores = await db.scores.toArray();
	const file = toLibraryFile(scores, $state.snapshot(prefs) as Record<string, unknown>);
	const date = new Date().toISOString().slice(0, 10);
	download(`viberato-library-${date}.json`, JSON.stringify(file), 'application/json');
}

export async function previewImport(text: string) {
	const parsed = await parseLibraryFile(text);
	const local = await db.scores.toArray();
	return { ...parsed, plan: planMerge(local, parsed.scores) };
}

export async function applyMerge(plan: MergePlan, settings?: Record<string, unknown>) {
	await db.scores.bulkPut([...plan.added, ...plan.updated]);
	applySettings(settings);
}

export async function replaceLibrary(text: string) {
	const { scores, settings } = await parseLibraryFile(text);
	await exportLibrary();
	await db.transaction('rw', db.scores, db.progress, async () => {
		await db.scores.clear();
		await db.progress.clear();
		await db.scores.bulkPut(scores);
	});
	applySettings(settings);
}

function applySettings(settings?: Record<string, unknown>) {
	Object.assign(prefs, sanitizePrefs(settings));
}
