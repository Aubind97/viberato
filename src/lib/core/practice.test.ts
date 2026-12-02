import { describe, expect, it } from 'vite-plus/test';
import { Clock } from './clock';
import { encodeControls, encodeNotes } from './codec';
import { parseLibraryFile, planMerge, toLibraryFile, type StoredScore } from './library';
import { NoteOffs, WaitMatcher, chords, type PracticeOptions } from './practice';
import { prepare } from './prepare';
import { CC, PART, SCHEMA_VERSION, type Note, type Score } from './score';

const score = (notes: Partial<Note>[], extra: Partial<Score> = {}): Score => ({
	id: 'a',
	title: 't',
	composer: '',
	difficulty: 0,
	ppq: 480,
	tracks: [],
	tempos: [{ tick: 0, bpm: 60 }], // 1 beat = 1 s
	timeSignatures: [],
	keySignatures: [],
	sections: [],
	controls: [],
	createdAt: 0,
	updatedAt: 0,
	schemaVersion: SCHEMA_VERSION,
	notes: notes.map((n) => ({
		tick: 0,
		durationTicks: 480,
		pitch: 60,
		velocity: 80,
		part: PART.right,
		track: 0,
		...n
	})),
	...extra
});

describe('clock', () => {
	it('pauses, seeks and changes speed without jumps', () => {
		let now = 0;
		const c = new Clock(() => now);
		c.play();
		now = 2;
		expect(c.time()).toBe(2);
		c.setSpeed(0.5);
		now = 4;
		expect(c.time()).toBe(3);
		c.pause();
		now = 10;
		expect(c.time()).toBe(3);
		c.seek(1);
		c.play();
		now = 12;
		expect(c.time()).toBe(2);
	});
});

describe('prepare', () => {
	it('extends sound to the end of the sustain pedal', () => {
		const p = prepare(
			score([{ tick: 0, durationTicks: 480 }], {
				controls: [
					{ tick: 240, controller: CC.sustain, value: 127, track: 0 },
					{ tick: 1440, controller: CC.sustain, value: 0, track: 0 }
				]
			})
		);
		expect(p.notes[0].end).toBe(1);
		expect(p.notes[0].soundEnd).toBe(3);
		expect(p.beats.filter((b) => b.bar).length).toBe(1);
	});
});

describe('wait matcher', () => {
	const notes = score([
		{ tick: 480, pitch: 60 },
		{ tick: 480, pitch: 64 },
		{ tick: 960, pitch: 67 },
		{ tick: 960, pitch: 40, part: PART.left }
	]);
	const opts = (o: Partial<PracticeOptions> = {}): PracticeOptions => ({
		mode: 'wait',
		parts: [PART.right],
		sensitivity: 'normal',
		wrongNotes: 'alert',
		range: [21, 108],
		...o
	});
	const make = (o?: Partial<PracticeOptions>) => {
		const p = prepare(notes);
		const op = opts(o);
		return new WaitMatcher(chords(p, op), op, () => 1);
	};

	it('groups chords and skips the other hand', () => {
		const m = make();
		expect(m.chords.map((c) => c.pitches)).toEqual([[60, 64], [67]]);
	});

	it('normal: holds until all notes struck, in any order, without holding', () => {
		const m = make();
		expect(m.update(0.5)).toBeNull();
		expect(m.update(1.2)).toBe(1);
		m.noteOn(64, 1);
		m.noteOff(64);
		expect(m.update(1)).toBe(1);
		m.noteOn(60, 1);
		expect(m.update(1)).toBeNull();
		expect(m.current?.pitches).toEqual([67]);
	});

	it('reports each completed chord, clean unless a wrong note was played while it was awaited', () => {
		const p = prepare(notes);
		const op = opts();
		const done: boolean[] = [];
		const m = new WaitMatcher(
			chords(p, op),
			op,
			() => 1,
			(clean) => done.push(clean)
		);
		m.noteOn(60, 1);
		m.noteOn(64, 1);
		m.update(1);
		m.noteOn(65, 2);
		m.noteOn(67, 2);
		m.update(2);
		expect(done).toEqual([true, false]);
	});

	it('accepts early presses inside the window so time never stops', () => {
		const m = make();
		m.noteOn(60, 0.6);
		m.noteOn(64, 0.6);
		expect(m.update(0.6)).toBeNull();
		expect(m.current?.pitches).toEqual([67]);
	});

	it('ignores presses before the early window', () => {
		const m = make();
		m.noteOn(60, 0.1);
		m.noteOn(64, 0.1);
		expect(m.update(1)).toBe(1);
	});

	it('relaxed: one correct note is enough', () => {
		const m = make({ sensitivity: 'relaxed' });
		m.noteOn(64, 1);
		expect(m.update(1)).toBeNull();
	});

	it('strict: notes must be held together', () => {
		const m = make({ sensitivity: 'strict' });
		m.noteOn(60, 1);
		m.noteOff(60);
		m.noteOn(64, 1);
		expect(m.update(1)).toBe(1);
		m.noteOn(60, 1);
		expect(m.update(1)).toBeNull();
	});

	it('force mode: a wrong note resets the chord', () => {
		const m = make({ wrongNotes: 'force' });
		m.noteOn(60, 1);
		expect(m.noteOn(61, 1).kind).toBe('wrong');
		m.noteOn(64, 1);
		expect(m.update(1)).toBe(1);
	});

	it('repeated pitch must be struck again', () => {
		const p = prepare(score([{ tick: 0 }, { tick: 480 }]));
		const op = opts();
		const m = new WaitMatcher(chords(p, op), op, () => 1);
		m.noteOn(60, 0);
		expect(m.update(0)).toBeNull();
		expect(m.update(1)).toBe(1); // still held from before, not counted
	});

	it('notes outside the calibrated range are not expected', () => {
		const m = make({ range: [62, 108] });
		expect(m.chords[0].pitches).toEqual([64]);
	});
});

describe('library', () => {
	const stored = async (id: string, updatedAt: number): Promise<StoredScore> => {
		const s = score([{}], { id, updatedAt });
		return { ...s, notes: await encodeNotes(s.notes), controls: await encodeControls(s.controls) };
	};

	it('round-trips through the export file', async () => {
		const file = JSON.stringify(toLibraryFile([await stored('a', 1)], { theme: 'dark' }));
		const { scores, settings } = await parseLibraryFile(file);
		expect(scores[0].id).toBe('a');
		expect(settings).toEqual({ theme: 'dark' });
	});

	it('rejects garbage', async () => {
		await expect(parseLibraryFile('nope')).rejects.toThrow();
		await expect(parseLibraryFile('{"format":"x"}')).rejects.toThrow();
		const bad = toLibraryFile([await stored('a', 1)]);
		bad.scores[0].notes = 'AAAA';
		await expect(parseLibraryFile(JSON.stringify(bad))).rejects.toThrow(/Corrupt/);
	});

	it('merges last-writer-wins', async () => {
		const plan = planMerge(
			[
				{ id: 'a', updatedAt: 5 },
				{ id: 'b', updatedAt: 5 }
			],
			[await stored('a', 9), await stored('b', 1), await stored('c', 1)]
		);
		expect(plan.updated.map((s) => s.id)).toEqual(['a']);
		expect(plan.skipped.map((s) => s.id)).toEqual(['b']);
		expect(plan.added.map((s) => s.id)).toEqual(['c']);
	});
});

describe('NoteOffs', () => {
	it('sends due note-offs, except on keys the player holds or pressed', () => {
		const offs = new NoteOffs();
		offs.add(60, 100);
		offs.add(62, 100);
		offs.add(64, 100);
		offs.add(65, 300);
		offs.take(64);
		expect(offs.flush(200, new Set([62]))).toEqual([60]);
		expect(offs.flush(400, new Set())).toEqual([65]);
	});

	it('keeps the latest note-off when the app replays a key', () => {
		const offs = new NoteOffs();
		offs.add(60, 300);
		offs.add(60, 100);
		expect(offs.flush(200, new Set())).toEqual([]);
	});
});
