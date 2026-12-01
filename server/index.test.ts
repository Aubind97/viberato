import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeControls, encodeNotes } from '../src/lib/core/codec';
import { toLibraryFile, type StoredScore } from '../src/lib/core/library';
import { SCHEMA_VERSION } from '../src/lib/core/score';
import { createHandler, openDb } from './index';

const dir = mkdtempSync(join(tmpdir(), 'viberato-'));
writeFileSync(join(dir, '404.html'), '<app>');
writeFileSync(join(dir, 'app.js'), 'js');

async function score(id: string, updatedAt: number, title = id): Promise<StoredScore> {
	return {
		id,
		schemaVersion: SCHEMA_VERSION,
		title,
		composer: '',
		difficulty: 0,
		ppq: 480,
		createdAt: 1,
		updatedAt,
		tracks: [],
		tempos: [],
		timeSignatures: [],
		keySignatures: [],
		sections: [],
		notes: await encodeNotes([{ tick: 0, durationTicks: 480, pitch: 60, velocity: 80, part: 2, track: 0 }]),
		controls: await encodeControls([])
	};
}

function server() {
	const handle = createHandler(openDb(':memory:'), dir);
	const call = (path: string, init?: RequestInit) => handle(new Request(`http://x${path}`, init));
	const put = async (...scores: StoredScore[]) =>
		call('/api/scores', { method: 'PUT', body: JSON.stringify(toLibraryFile(scores)) });
	const get = async (after = 0) => {
		const res = await call(`/api/scores?after=${after}`);
		return {
			cursor: Number(res.headers.get('X-Cursor')),
			titles: (await res.json()).scores.map((s: StoredScore) => s.title)
		};
	};
	return { call, put, get };
}

describe('server', () => {
	test('health', async () => {
		expect(await (await server().call('/api/health')).json()).toEqual({ app: 'viberato' });
	});

	test('newer wins, older is ignored, cursor only returns later changes', async () => {
		const s = server();
		await s.put(await score('a', 10, 'a1'), await score('b', 10, 'b1'));
		const first = await s.get();
		expect(first.titles).toEqual(['a1', 'b1']);

		expect(await (await s.put(await score('a', 5, 'old'))).json()).toEqual({ accepted: 0 });
		expect(await (await s.put(await score('a', 20, 'a2'))).json()).toEqual({ accepted: 1 });

		const next = await s.get(first.cursor);
		expect(next.titles).toEqual(['a2']);
		expect((await s.get(next.cursor)).titles).toEqual([]);
	});

	test('rejects invalid payloads', async () => {
		const s = server();
		expect((await s.call('/api/scores', { method: 'PUT', body: '{"format":"nope"}' })).status).toBe(400);
		const bad = { ...toLibraryFile([await score('a', 1)]) };
		bad.scores[0].notes = 'AAAA';
		expect((await s.call('/api/scores', { method: 'PUT', body: JSON.stringify(bad) })).status).toBe(400);
	});

	test('serves files, SPA fallback, no path traversal', async () => {
		const s = server();
		expect(await (await s.call('/app.js')).text()).toBe('js');
		expect(await (await s.call('/practice/123')).text()).toBe('<app>');
		expect(await (await s.call('/..%2f..%2fetc%2fpasswd')).text()).not.toContain('root:');
	});

	const entry = (id: string, seconds = 60) => ({
		id,
		scoreId: 'a',
		day: '2026-12-01',
		startedAt: 1,
		seconds,
		mode: 'playAlong',
		speed: 1,
		score: 1200,
		maxCombo: 30,
		mastery: 0.9
	});

	async function login(s: ReturnType<typeof server>, path: string, name: string, password = 'secret-pw') {
		const res = await s.call(`/api/${path}`, { method: 'POST', body: JSON.stringify({ name, password }) });
		const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
		return { res, cookie };
	}

	test('signup, login, me, logout', async () => {
		const s = server();
		const a = await login(s, 'signup', 'Ann');
		expect(a.res.status).toBe(200);
		expect(a.res.headers.get('set-cookie')).toContain('HttpOnly');
		expect((await login(s, 'signup', 'ann')).res.status).toBe(409);
		expect((await login(s, 'login', 'Ann', 'wrong-pw')).res.status).toBe(401);
		expect((await login(s, 'signup', 'Bob', 'short')).res.status).toBe(400);

		const b = await login(s, 'login', 'ann');
		expect(await (await s.call('/api/me', { headers: { cookie: b.cookie } })).json()).toEqual({
			name: 'Ann'
		});
		await s.call('/api/logout', { method: 'POST', headers: { cookie: b.cookie } });
		expect((await s.call('/api/me', { headers: { cookie: b.cookie } })).status).toBe(401);
		expect((await s.call('/api/me', { headers: { cookie: a.cookie } })).status).toBe(200);
	});

	test('practice is per user, upserted by id, validated', async () => {
		const s = server();
		const ann = (await login(s, 'signup', 'Ann')).cookie;
		const bob = (await login(s, 'signup', 'Bob')).cookie;
		const put = (cookie: string, entries: unknown[]) =>
			s.call('/api/practice', { method: 'PUT', headers: { cookie }, body: JSON.stringify({ entries }) });
		const get = async (cookie: string) =>
			(await (await s.call('/api/practice', { headers: { cookie } })).json()).entries;

		expect((await put('', [entry('x')])).status).toBe(401);
		expect((await put(ann, [{ ...entry('x'), day: 'today' }])).status).toBe(400);
		await put(ann, [entry('x', 60)]);
		await put(ann, [entry('x', 120)]);
		await put(bob, [entry('x', 999)]);
		expect(await get(ann)).toEqual([entry('x', 120)]);
		expect(await get(bob)).toEqual([]);
		const bars = [[0, 3, 4]];
		await put(ann, [{ ...entry('x', 180), bars }]);
		expect((await get(ann))[0].bars).toEqual(bars);
		expect((await put(ann, [{ ...entry('x'), bars: [[0, 5, 4]] }])).status).toBe(400);
		expect((await put(ann, [{ ...entry('x'), bars: [[0, -1, 4]] }])).status).toBe(400);

		const del = (cookie: string, body: unknown) =>
			s.call('/api/practice', { method: 'DELETE', headers: { cookie }, body: JSON.stringify(body) });
		await put(ann, [entry('y'), { ...entry('z'), scoreId: 'other' }]);
		await put(bob, [entry('b')]);
		expect((await del(ann, {})).status).toBe(400);
		await del(ann, { ids: ['y', 'b'] });
		expect((await get(ann)).map((e: { id: string }) => e.id).sort()).toEqual(['x', 'z']);
		expect(await get(bob)).toHaveLength(1);
		await del(ann, { scoreId: entry('x').scoreId });
		expect((await get(ann)).map((e: { id: string }) => e.id)).toEqual(['z']);
	});
});
