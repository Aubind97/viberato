import { Database } from 'bun:sqlite';
import { resolve, sep } from 'node:path';
import { parseLibraryFile, toLibraryFile } from '../src/lib/core/library';

export const MAX_BODY = 20 * 1024 * 1024;

export function openDb(path: string) {
	const db = new Database(path, { create: true, strict: true });
	db.run('PRAGMA journal_mode = WAL');
	// seq: server-side change counter, so clients never miss a write because of a skewed device clock.
	db.run(`CREATE TABLE IF NOT EXISTS scores (
		id TEXT PRIMARY KEY,
		updated_at INTEGER NOT NULL,
		seq INTEGER NOT NULL,
		data TEXT NOT NULL
	)`);
	db.run('CREATE INDEX IF NOT EXISTS scores_seq ON scores (seq)');
	return db;
}

const json = (body: unknown, init?: ResponseInit) => Response.json(body, init);

export function createHandler(db: Database, staticDir: string) {
	const root = resolve(staticDir);
	const since = db.query<{ data: string; seq: number }, { after: number }>(
		'SELECT data, seq FROM scores WHERE seq > $after ORDER BY seq'
	);
	const nextSeq = db.query<{ seq: number }, []>('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM scores');
	const upsert = db.query(
		`INSERT INTO scores (id, updated_at, seq, data) VALUES ($id, $updatedAt, $seq, $data)
		ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, seq = excluded.seq, data = excluded.data
		WHERE excluded.updated_at > scores.updated_at`
	);
	const save = db.transaction((scores: ReturnType<typeof toLibraryFile>['scores']) => {
		let accepted = 0;
		for (const s of scores) {
			const { seq } = nextSeq.get()!;
			accepted += upsert.run({ id: s.id, updatedAt: s.updatedAt, seq, data: JSON.stringify(s) }).changes;
		}
		return accepted;
	});

	async function api(req: Request, path: string): Promise<Response> {
		if (path === 'health') return json({ app: 'viberato' });
		if (path !== 'scores') return json({ error: 'Not found' }, { status: 404 });

		if (req.method === 'GET') {
			const after = Number(new URL(req.url).searchParams.get('after') ?? 0) || 0;
			const rows = since.all({ after });
			const file = { ...toLibraryFile([]), scores: rows.map((r) => JSON.parse(r.data)) };
			return json(file, { headers: { 'X-Cursor': String(rows.at(-1)?.seq ?? after) } });
		}
		if (req.method === 'PUT') {
			if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY)
				return json({ error: 'Too large' }, { status: 413 });
			try {
				const { scores } = await parseLibraryFile(await req.text());
				return json({ accepted: save(toLibraryFile(scores).scores) });
			} catch (e) {
				return json({ error: (e as Error).message }, { status: 400 });
			}
		}
		return json({ error: 'Method not allowed' }, { status: 405 });
	}

	async function serveStatic(pathname: string): Promise<Response> {
		const path = resolve(root, '.' + decodeURIComponent(pathname));
		if (path !== root && !path.startsWith(root + sep)) return new Response('Not found', { status: 404 });
		const file = Bun.file(path);
		if (path !== root && (await file.exists())) {
			const immutable = pathname.includes('/_app/immutable/');
			return new Response(file, {
				headers: immutable ? { 'Cache-Control': 'public, max-age=31536000, immutable' } : {}
			});
		}
		// SPA fallback: every unknown page is rendered client-side.
		return new Response(Bun.file(resolve(root, '404.html')), { headers: { 'Content-Type': 'text/html' } });
	}

	return (req: Request) => {
		const { pathname } = new URL(req.url);
		return pathname.startsWith('/api/') ? api(req, pathname.slice(5)) : serveStatic(pathname);
	};
}

if (import.meta.main) {
	const dataDir = process.env.DATA_DIR ?? '/data';
	const db = openDb(`${dataDir}/viberato.db`);
	const server = Bun.serve({
		port: Number(process.env.PORT ?? 3000),
		maxRequestBodySize: MAX_BODY,
		fetch: createHandler(db, process.env.STATIC_DIR ?? 'build')
	});
	console.log(`viberato on ${server.url} (data in ${dataDir})`);
}
