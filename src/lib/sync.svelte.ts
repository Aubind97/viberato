import { resolve } from '$app/paths';
import { parseLibraryFile, planMerge, toLibraryFile } from './core/library';
import { db } from './db';
import { t } from './i18n';
import { describe, log } from './log';
import { toast } from './toasts.svelte';

/** Shared library on a self-hosted server: off unless `/api/health` answers (never on GitHub Pages). */
export const sync = $state({ enabled: false, failing: false, lastSync: 0 });

const INTERVAL = 10_000;
export const api = (path: string) => `${resolve('/')}api/${path}`;

interface SyncState {
	cursor: number;
	pushedAt: number;
}

let running: Promise<void> | null = null;

export async function startSync() {
	const health = await fetch(api('health'))
		.then((r) => (r.ok ? r.json() : null))
		.catch(() => null);
	if (health?.app !== 'viberato') return;
	sync.enabled = true;
	log('info', 'Shared library: server found');
	const visible = () => document.visibilityState === 'visible' && void syncNow();
	visible();
	setInterval(visible, INTERVAL);
	document.addEventListener('visibilitychange', visible);
}

export function syncNow(): Promise<void> {
	return (running ??= run().finally(() => (running = null)));
}

async function run() {
	try {
		const state = ((await db.settings.get('sync'))?.value as SyncState) ?? { cursor: 0, pushedAt: 0 };

		const changed = await db.scores.where('updatedAt').above(state.pushedAt).toArray();
		if (changed.length) {
			const res = await fetch(api('scores'), {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(toLibraryFile(changed))
			});
			if (!res.ok) throw new Error(`push ${res.status}: ${await res.text()}`);
			state.pushedAt = Math.max(...changed.map((s) => s.updatedAt));
		}

		const res = await fetch(api(`scores?after=${state.cursor}`));
		if (!res.ok) throw new Error(`pull ${res.status}: ${await res.text()}`);
		const { scores } = await parseLibraryFile(await res.text());
		if (scores.length) {
			const local = await db.scores.bulkGet(scores.map((s) => s.id));
			const plan = planMerge(
				local.filter((s) => s !== undefined),
				scores
			);
			const incoming = [...plan.added, ...plan.updated];
			if (incoming.length) {
				await db.scores.bulkPut(incoming);
				log('info', `Shared library: ${incoming.length} piece(s) received`);
			}
		}
		state.cursor = Number(res.headers.get('X-Cursor')) || state.cursor;
		await db.settings.put({ key: 'sync', value: state });

		if (sync.failing) log('info', 'Shared library: back online');
		sync.failing = false;
		sync.lastSync = Date.now();
	} catch (e) {
		if (!sync.failing) {
			log('error', `Shared library: ${describe(e)}`);
			toast(t('sync.failed'), 'warning', 6000);
		}
		sync.failing = true;
	}
}
