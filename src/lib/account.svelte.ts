import { ulid } from './core/score';
import type { RunStats } from './core/scoring';
import { localDay, type PracticeEntry } from './core/stats';
import type { Engine } from './engine.svelte';
import { describe, log } from './log';
import { prefs } from './prefs.svelte';
import { api, sync } from './sync.svelte';

/** Optional account on a self-hosted server. Without one, scores are shown but never stored. */
export const account = $state({ name: null as string | null });

const MIN_SECONDS = 10;
const FLUSH_MS = 60_000;

export async function loadAccount() {
	if (!sync.enabled) return;
	const res = await fetch(api('me')).catch(() => null);
	account.name = res?.ok ? (await res.json()).name : null;
}

/** Logs in or signs up; returns an error message, or null on success. */
export async function signIn(
	kind: 'login' | 'signup',
	name: string,
	password: string
): Promise<string | null> {
	const res = await fetch(api(kind), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ name, password })
	}).catch((e) => e as Error);
	if (res instanceof Error) return describe(res);
	const body = await res.json().catch(() => ({}));
	if (!res.ok) return body.error ?? `HTTP ${res.status}`;
	account.name = body.name;
	return null;
}

export async function signOut() {
	await fetch(api('logout'), { method: 'POST' }).catch(() => null);
	account.name = null;
}

export async function fetchPractice(): Promise<PracticeEntry[]> {
	const res = await fetch(api('practice'));
	if (!res.ok) throw new Error(`practice ${res.status}`);
	return (await res.json()).entries;
}

/** Deletes some practice sessions, or every session of one piece. */
export async function deletePractice(what: { ids: string[] } | { scoreId: string }) {
	const res = await fetch(api('practice'), {
		method: 'DELETE',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(what)
	});
	if (!res.ok) throw new Error(`practice ${res.status}`);
}

/** Records time spent practising a piece and its best scored run, while logged in. */
export function trackPractice(scoreId: string, engine: Engine): () => void {
	const start = (): PracticeEntry => ({
		id: ulid(),
		scoreId,
		day: localDay(),
		startedAt: Date.now(),
		seconds: 0,
		mode: prefs.mode,
		speed: prefs.speed,
		score: null,
		maxCombo: null,
		mastery: null
	});
	let entry = start();
	let dirty = false;

	const flush = () => {
		// Short visits are skipped, unless they finished a scored run (short exercises).
		if (!account.name || !dirty || (entry.seconds < MIN_SECONDS && entry.score === null)) return;
		dirty = false;
		fetch(api('practice'), {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ entries: [entry] }),
			keepalive: true
		}).catch((e) => log('warn', `Practice not saved: ${describe(e)}`));
	};

	let last = performance.now();
	const tick = setInterval(() => {
		const now = performance.now();
		if (engine.clock.playing) {
			entry.seconds = Math.round(entry.seconds + (now - last) / 1000);
			dirty = true;
		}
		last = now;
		if (prefs.mode !== entry.mode) {
			flush();
			entry = start();
		}
		entry.speed = prefs.speed;
	}, 1000);
	const periodic = setInterval(flush, FLUSH_MS);
	const onRun = (r: RunStats, bars: Map<number, [number, number]>) => {
		const merged = new Map((entry.bars ?? []).map(([i, ok, total]) => [i, [ok, total]]));
		for (const [i, [ok, total]] of bars) {
			const c = merged.get(i) ?? [0, 0];
			merged.set(i, [c[0] + ok, c[1] + total]);
		}
		entry.bars = [...merged].map(([i, [ok, total]]) => [i, ok, total]);
		if (entry.score === null || r.score > entry.score)
			Object.assign(entry, { score: r.score, maxCombo: r.maxCombo, mastery: r.mastery });
		dirty = true;
		flush();
	};
	const onHide = () => document.visibilityState === 'hidden' && flush();
	engine.onRun.add(onRun);
	document.addEventListener('visibilitychange', onHide);
	return () => {
		clearInterval(tick);
		clearInterval(periodic);
		engine.onRun.delete(onRun);
		document.removeEventListener('visibilitychange', onHide);
		flush();
	};
}
