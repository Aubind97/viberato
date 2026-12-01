/** One practice session on a piece, as stored by the self-hosted server. */
export interface PracticeEntry {
	id: string;
	scoreId: string;
	day: string; // YYYY-MM-DD, local
	startedAt: number;
	seconds: number;
	mode: string;
	speed: number;
	score: number | null;
	maxCombo: number | null;
	mastery: number | null;
	/** Per-bar results of the session's finished runs: `[bar index, ok, total]`. */
	bars?: [number, number, number][] | null;
}

export interface PieceStats {
	scoreId: string;
	seconds: number;
	sessions: number;
	bestScore: number | null;
	bestMastery: number | null;
	maxCombo: number | null;
	lastPlayed: number;
}

const DAY_MS = 86_400_000;
export const addDays = (day: string, n: number) =>
	new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
export const localDay = (d = new Date()) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const best = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

export function practiceStats(entries: PracticeEntry[], today: string) {
	const days = new Map<string, number>();
	const pieces = new Map<string, PieceStats>();
	let seconds = 0;
	for (const e of entries) {
		seconds += e.seconds;
		days.set(e.day, (days.get(e.day) ?? 0) + e.seconds);
		const p = pieces.get(e.scoreId) ?? {
			scoreId: e.scoreId,
			seconds: 0,
			sessions: 0,
			bestScore: null,
			bestMastery: null,
			maxCombo: null,
			lastPlayed: 0
		};
		p.seconds += e.seconds;
		p.sessions++;
		p.bestScore = best(p.bestScore, e.score);
		p.bestMastery = best(p.bestMastery, e.mastery);
		p.maxCombo = best(p.maxCombo, e.maxCombo);
		p.lastPlayed = Math.max(p.lastPlayed, e.startedAt);
		pieces.set(e.scoreId, p);
	}
	// A streak still counts until the end of today, even if today has no practice yet.
	let streak = 0;
	for (let d = days.has(today) ? today : addDays(today, -1); days.has(d); d = addDays(d, -1)) streak++;
	return {
		days,
		seconds,
		sessions: entries.length,
		streak,
		pieces: [...pieces.values()].sort((a, b) => b.seconds - a.seconds)
	};
}

/** Adds up one piece's per-bar results from `sinceDay` on: bar index → [ok, total]. */
export function pieceHeat(entries: PracticeEntry[], scoreId: string, sinceDay: string) {
	const out = new Map<number, [number, number]>();
	for (const e of entries) {
		if (e.scoreId !== scoreId || e.day < sinceDay) continue;
		for (const [bar, ok, total] of e.bars ?? []) {
			const c = out.get(bar) ?? [0, 0];
			c[0] += ok;
			c[1] += total;
			out.set(bar, c);
		}
	}
	return out;
}
