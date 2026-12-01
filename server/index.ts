import { Database } from 'bun:sqlite';
import { resolve, sep } from 'node:path';
import { parseLibraryFile, toLibraryFile } from '../src/lib/core/library';
import type { PracticeEntry } from '../src/lib/core/stats';

export const MAX_BODY = 20 * 1024 * 1024;

export function openDb(path: string) {
	const db = new Database(path, { create: true, strict: true });
	db.run('PRAGMA journal_mode = WAL');
	db.run('PRAGMA foreign_keys = ON');
	// seq: server-side change counter, so clients never miss a write because of a skewed device clock.
	db.run(`CREATE TABLE IF NOT EXISTS scores (
		id TEXT PRIMARY KEY,
		updated_at INTEGER NOT NULL,
		seq INTEGER NOT NULL,
		data TEXT NOT NULL
	)`);
	db.run('CREATE INDEX IF NOT EXISTS scores_seq ON scores (seq)');
	db.run(`CREATE TABLE IF NOT EXISTS users (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL UNIQUE COLLATE NOCASE,
		password_hash TEXT NOT NULL,
		created_at INTEGER NOT NULL
	)`);
	db.run(`CREATE TABLE IF NOT EXISTS sessions (
		token_hash TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
		expires_at INTEGER NOT NULL
	)`);
	// One row per practice session on a piece; the client generates the id and re-sends it as the session grows.
	db.run(`CREATE TABLE IF NOT EXISTS practice (
		id TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
		score_id TEXT NOT NULL,
		day TEXT NOT NULL,
		started_at INTEGER NOT NULL,
		seconds REAL NOT NULL,
		mode TEXT NOT NULL,
		speed REAL NOT NULL,
		score INTEGER,
		max_combo INTEGER,
		mastery REAL
	)`);
	db.run('CREATE INDEX IF NOT EXISTS practice_user ON practice (user_id, started_at)');
	// Per-bar results, JSON `[bar, ok, total][]`; added after the first release.
	const columns = db.query<{ name: string }, []>('PRAGMA table_info(practice)').all();
	if (!columns.some((c) => c.name === 'bars')) db.run('ALTER TABLE practice ADD COLUMN bars TEXT');
	return db;
}

export const SESSION_DAYS = 90;
const COOKIE = 'viberato_session';

const isStr = (v: unknown, max: number): v is string =>
	typeof v === 'string' && v.length > 0 && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isNumOrNull = (v: unknown) => v === null || isNum(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const validBars = (v: unknown) =>
	v === undefined ||
	v === null ||
	(Array.isArray(v) &&
		v.length <= 5000 &&
		v.every(
			(b) => Array.isArray(b) && b.length === 3 && b.every(isCount) && (b[1] as number) <= (b[2] as number)
		));

function validEntry(e: unknown): e is PracticeEntry {
	const x = e as Record<string, unknown>;
	return (
		!!x &&
		isStr(x.id, 64) &&
		isStr(x.scoreId, 64) &&
		typeof x.day === 'string' &&
		/^\d{4}-\d{2}-\d{2}$/.test(x.day) &&
		isNum(x.startedAt) &&
		isNum(x.seconds) &&
		x.seconds < 86400 &&
		isStr(x.mode, 16) &&
		isNum(x.speed) &&
		isNumOrNull(x.score) &&
		isNumOrNull(x.maxCombo) &&
		isNumOrNull(x.mastery) &&
		validBars(x.bars)
	);
}

const sha256 = (s: string) => new Bun.CryptoHasher('sha256').update(s).digest('hex');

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

	const findUser = db.query<{ id: number; name: string; password_hash: string }, { name: string }>(
		'SELECT id, name, password_hash FROM users WHERE name = $name'
	);
	const addUser = db.query<{ id: number }, { name: string; hash: string; now: number }>(
		'INSERT INTO users (name, password_hash, created_at) VALUES ($name, $hash, $now) RETURNING id'
	);
	const addSession = db.query(
		'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($hash, $userId, $expiresAt)'
	);
	const sessionUser = db.query<{ id: number; name: string }, { hash: string; now: number }>(
		`SELECT users.id, users.name FROM sessions JOIN users ON users.id = sessions.user_id
		WHERE token_hash = $hash AND expires_at > $now`
	);
	const dropSession = db.query('DELETE FROM sessions WHERE token_hash = $hash');
	const userPractice = db.query<Omit<PracticeEntry, 'bars'> & { bars: string | null }, { userId: number }>(
		`SELECT id, score_id AS scoreId, day, started_at AS startedAt, seconds, mode, speed, score,
		max_combo AS maxCombo, mastery, bars FROM practice WHERE user_id = $userId ORDER BY started_at`
	);
	const upsertPractice = db.query(
		`INSERT INTO practice (id, user_id, score_id, day, started_at, seconds, mode, speed, score, max_combo, mastery, bars)
		VALUES ($id, $userId, $scoreId, $day, $startedAt, $seconds, $mode, $speed, $score, $maxCombo, $mastery, $bars)
		ON CONFLICT (id) DO UPDATE SET seconds = excluded.seconds, score = excluded.score,
		max_combo = excluded.max_combo, mastery = excluded.mastery, bars = excluded.bars
		WHERE practice.user_id = excluded.user_id`
	);
	const dropPractice = db.query('DELETE FROM practice WHERE user_id = $userId AND id = $id');
	const dropPiecePractice = db.query('DELETE FROM practice WHERE user_id = $userId AND score_id = $scoreId');
	const deletePractice = db.transaction((userId: number, ids: string[]) => {
		for (const id of ids) dropPractice.run({ userId, id });
	});
	const savePractice = db.transaction((userId: number, entries: PracticeEntry[]) => {
		for (const e of entries)
			upsertPractice.run({
				id: e.id,
				userId,
				scoreId: e.scoreId,
				day: e.day,
				startedAt: e.startedAt,
				seconds: e.seconds,
				mode: e.mode,
				speed: e.speed,
				score: e.score,
				maxCombo: e.maxCombo,
				mastery: e.mastery,
				bars: e.bars ? JSON.stringify(e.bars) : null
			});
	});

	const tokenOf = (req: Request) =>
		req.headers
			.get('cookie')
			?.split(/;\s*/)
			.find((c) => c.startsWith(`${COOKIE}=`))
			?.slice(COOKIE.length + 1);
	const userOf = (req: Request) => {
		const token = tokenOf(req);
		return token ? sessionUser.get({ hash: sha256(token), now: Date.now() }) : null;
	};
	const cookie = (req: Request, value: string, maxAge: number) => {
		const secure = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
		return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
	};
	const startSession = (req: Request, user: { id: number; name: string }) => {
		const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
		const maxAge = SESSION_DAYS * 86400;
		addSession.run({ hash: sha256(token), userId: user.id, expiresAt: Date.now() + maxAge * 1000 });
		return json({ name: user.name }, { headers: { 'Set-Cookie': cookie(req, token, maxAge) } });
	};
	const credentials = async (req: Request) => {
		const body = (await req.json().catch(() => null)) as { name?: unknown; password?: unknown } | null;
		const name = typeof body?.name === 'string' ? body.name.trim() : '';
		const password = typeof body?.password === 'string' ? body.password : '';
		return name.length >= 1 && name.length <= 40 && password.length >= 8 && password.length <= 200
			? { name, password }
			: null;
	};

	async function auth(req: Request, path: string): Promise<Response> {
		if (path === 'me') {
			const user = userOf(req);
			return user ? json({ name: user.name }) : json({ error: 'Not logged in' }, { status: 401 });
		}
		if (req.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 });
		if (path === 'logout') {
			const token = tokenOf(req);
			if (token) dropSession.run({ hash: sha256(token) });
			return json({}, { headers: { 'Set-Cookie': cookie(req, '', 0) } });
		}
		const c = await credentials(req);
		if (!c) return json({ error: 'Name (1–40) and password (8+) required' }, { status: 400 });
		if (path === 'signup') {
			if (findUser.get({ name: c.name })) return json({ error: 'Name taken' }, { status: 409 });
			const hash = await Bun.password.hash(c.password);
			const { id } = addUser.get({ name: c.name, hash, now: Date.now() })!;
			return startSession(req, { id, name: c.name });
		}
		const user = findUser.get({ name: c.name });
		if (!user || !(await Bun.password.verify(c.password, user.password_hash)))
			return json({ error: 'Wrong name or password' }, { status: 401 });
		return startSession(req, user);
	}

	async function practice(req: Request): Promise<Response> {
		const user = userOf(req);
		if (!user) return json({ error: 'Not logged in' }, { status: 401 });
		if (req.method === 'GET')
			return json({
				entries: userPractice
					.all({ userId: user.id })
					.map((r) => ({ ...r, bars: r.bars ? JSON.parse(r.bars) : undefined }))
			});
		if (req.method === 'DELETE') {
			const body = (await req.json().catch(() => null)) as { ids?: unknown; scoreId?: unknown } | null;
			if (isStr(body?.scoreId, 64)) dropPiecePractice.run({ userId: user.id, scoreId: body.scoreId });
			else if (Array.isArray(body?.ids) && body.ids.length <= 500 && body.ids.every((i) => isStr(i, 64)))
				deletePractice(user.id, body.ids);
			else return json({ error: 'Give ids or a scoreId' }, { status: 400 });
			return json({ deleted: true });
		}
		if (req.method !== 'PUT') return json({ error: 'Method not allowed' }, { status: 405 });
		const body = (await req.json().catch(() => null)) as { entries?: unknown } | null;
		const entries = body?.entries;
		if (!Array.isArray(entries) || entries.length > 500 || !entries.every(validEntry))
			return json({ error: 'Invalid entries' }, { status: 400 });
		savePractice(user.id, entries);
		return json({ accepted: entries.length });
	}

	async function api(req: Request, path: string): Promise<Response> {
		if (path === 'health') return json({ app: 'viberato' });
		if (['me', 'login', 'signup', 'logout'].includes(path)) return auth(req, path);
		if (path === 'practice') return practice(req);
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
