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
});
