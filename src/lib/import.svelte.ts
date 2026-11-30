import { importMidi } from './core/midi';
import { db, saveScore } from './db';
import { asSample } from './sample';
import type { Score } from './core/score';
import { t } from './i18n';
import { toast } from './toasts.svelte';

/** Parsed files waiting for review on the import screen. Nothing is saved before the user confirms. */
class ImportQueue {
	items = $state.raw<Score[]>([]);

	/** Parses files into the queue; returns how many were added. */
	async add(files: Iterable<File>): Promise<number> {
		const parsed: Score[] = [];
		for (const file of files) {
			try {
				const score = importMidi(
					new Uint8Array(await file.arrayBuffer()),
					file.name.replace(/\.midi?$/i, '')
				);
				if (!score.notes.length) throw new Error('no notes');
				parsed.push(score);
			} catch (e) {
				toast(t('library.importFailed', { name: file.name, error: (e as Error).message }), 'danger', 6000);
			}
		}
		this.items = [...this.items, ...parsed];
		return parsed.length;
	}

	next() {
		this.items = this.items.slice(1);
	}

	clear() {
		this.items = [];
	}
}

export const importQueue = new ImportQueue();

export function download(name: string, data: BlobPart, type: string) {
	const url = URL.createObjectURL(new Blob([data], { type }));
	const a = Object.assign(document.createElement('a'), { href: url, download: name });
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileSafe = (s: string) => s.replace(/[^\w\- ]+/g, '').trim() || 'piece';

/** Files shared from Android (stashed by the service worker's share target). */
export async function takeSharedFiles(): Promise<File[]> {
	if (!('caches' in window)) return [];
	const cache = await caches.open('viberato-share');
	const files: File[] = [];
	for (const req of await cache.keys()) {
		const res = await cache.match(req);
		const name = decodeURIComponent(new URL(req.url).pathname.split('/').pop() ?? 'shared.mid');
		if (res) files.push(new File([await res.blob()], name));
		await cache.delete(req);
	}
	return files;
}

/** Adds the sample piece once per device; the flag keeps a deleted sample from coming back. */
export async function seedSample(url: string) {
	if (await db.settings.get('seeded')) return;
	const res = await fetch(url);
	if (!res.ok) return;
	await saveScore(asSample(importMidi(new Uint8Array(await res.arrayBuffer()), 'Maple Leaf Rag')), false);
	await db.settings.put({ key: 'seeded', value: true });
}
