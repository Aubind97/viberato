import type { StopFn } from 'smplr';
import { audio, ensureAudio } from './audio.svelte';
import { Clock } from './core/clock';
import { inputs, type InputEvent } from './core/input';
import {
	NoteOffs,
	SENSITIVITY,
	WaitMatcher,
	chords,
	isPractised,
	type Feedback,
	type PracticeOptions
} from './core/practice';
import { ScoreKeeper, WaitScorer, barCounts, type RunStats } from './core/scoring';
import { lowerBound, prepare, type PlayNote, type Prepared } from './core/prepare';
import type { Frame, KeyState, Renderer, View } from './core/renderer';
import { PART, type Score } from './core/score';
import { midiOutput, playMyNotes, playableRange } from './inputs/midi.svelte';
import { prefs } from './prefs.svelte';
import { PIANO_RANGE } from './instruments/piano';
import { FallingNotesRenderer } from './renderers/falling-notes';
import { onThemeChange } from './theme';

const LOOKAHEAD = 0.15; // seconds of song scheduled ahead of the clock
const FLASH = 0.18;
const UI_INTERVAL = 66;

/**
 * Owns the single rAF loop: clock → practice rules → audio scheduling → renderer.
 * Svelte only reads `ui`, refreshed at ~15 Hz; nothing reactive is written per frame.
 */
export class Engine {
	readonly clock = new Clock();
	readonly renderer = new FallingNotesRenderer();
	prepared = $state.raw<Prepared | null>(null);
	score: Score | null = null;
	matcher: WaitMatcher | null = null;
	keeper: ScoreKeeper | null = null;
	waitScore: WaitScorer | null = null;
	/** Called when a scored run ends (loop wrap or end of piece), with its per-bar results. */
	readonly onRun = new Set<(r: RunStats, bars: Map<number, [number, number]>, pieceEnd: boolean) => void>();
	loop = $state.raw<[number, number] | null>(null);
	secondsPerScreen = prefs.secondsPerScreen;
	range: [number, number] = playableRange();
	/** Editor: always plays everything, and adds selection/grid to each frame. */
	listenOnly = false;
	decorate?: (f: Frame) => void;
	/** Per-frame listeners for views that must track the clock smoothly (timeline playhead). */
	readonly onFrame = new Set<(t: number) => void>();

	readonly ui = $state({
		time: 0,
		playing: false,
		waiting: false,
		keyboardHeight: 0,
		run: null as RunStats | null,
		stats: { fps: 0, frameMs: 0, notes: 0, pool: 0, heap: 0 }
	});

	private raf = 0;
	private lastUi = 0;
	private nextToSchedule = 0;
	private nextBeat = 0;
	private countInUntil: number | null = null;
	private clicks: { time: number; accent: boolean }[] = [];
	private lastFrame = 0;
	private held = new Set<number>();
	private flashes = new Map<number, { kind: Feedback['kind']; until: number }>();
	private keys = new Map<number, KeyState>();
	private sounding = new Map<number, StopFn>();
	private midiOffs = new NoteOffs();
	private pedalDown = false;
	private lastSource: string | null = null; // the input being played on
	private pendingRelease = new Set<number>();
	private cleanups: (() => void)[] = [];
	private frameTimes: number[] = [];
	/** Scrub inertia in seconds per second; gestures set it on release. */
	velocity = 0;

	private destroyed = false;
	/** Sheet or mixed view, drawn in `staffHost` above the keyboard. */
	private staff: Renderer | null = null;
	private view: View = 'falling';
	private staffHost = document.createElement('div');

	async mount(el: HTMLElement) {
		await this.renderer.mount(el);
		if (this.destroyed) return;
		this.staffHost.className = 'staff-host';
		this.staffHost.hidden = true;
		el.append(this.staffHost);
		this.cleanups.push(
			inputs.on((e) => this.onInput(e)),
			onThemeChange(() => this.renderer.retheme())
		);
		const tick = (now: number) => {
			this.frame(now);
			this.raf = requestAnimationFrame(tick);
		};
		this.raf = requestAnimationFrame(tick);
	}

	destroy() {
		this.destroyed = true;
		cancelAnimationFrame(this.raf);
		this.silence();
		this.cleanups.forEach((c) => c());
		this.renderer.destroy();
		this.staff?.destroy();
	}

	/** Loads a score; returns how many played notes fall outside the keyboard range. */
	load(score: Score): number {
		this.score = score;
		this.prepared = prepare(score);
		this.range = this.listenOnly ? PIANO_RANGE : playableRange();
		this.renderer.setScore(this.prepared, this.range);
		this.staff?.setScore(this.prepared, this.range, score);
		const [lo, hi] = this.range;
		this.configure();
		return this.prepared.notes.filter((n) => n.part !== PART.ignore && (n.pitch < lo || n.pitch > hi)).length;
	}

	get options(): PracticeOptions {
		return {
			mode: this.listenOnly ? 'listen' : prefs.mode,
			parts: prefs.parts,
			sensitivity: prefs.sensitivity,
			wrongNotes: prefs.wrongNotes,
			range: this.range
		};
	}

	/** Rebuild practice rules after an option change. */
	configure() {
		const p = this.prepared;
		if (!p) return;
		const o = this.options;
		this.waitScore = o.mode === 'wait' ? new WaitScorer() : null;
		this.matcher =
			o.mode === 'wait'
				? new WaitMatcher(
						chords(p, o),
						o,
						(t) => this.beatSeconds(t),
						(clean, start) => this.waitScore?.chord(clean, start)
					)
				: null;
		this.matcher?.seek(this.clock.time());
		this.keeper =
			o.mode === 'playAlong'
				? new ScoreKeeper(
						p.notes.filter((n) => isPractised(n, o)),
						(t) => SENSITIVITY[o.sensitivity].earlyBeats * this.beatSeconds(t)
					)
				: null;
		this.keeper?.reset(this.clock.time());
		this.ui.run = null;
		this.clock.setSpeed(prefs.speed);
		this.resync();
	}

	beatSeconds(t: number) {
		return this.prepared ? 60 / this.prepared.map.bpmAt(this.prepared.map.toTick(Math.max(0, t))) : 0.5;
	}

	async play() {
		await ensureAudio();
		const t = this.clock.time();
		if (this.loop && (t < this.loop[0] - 0.01 || t >= this.loop[1])) this.seek(this.loop[0]);
		else if (t >= this.prepared!.duration - 0.01) this.seek(0);
		if (prefs.countIn) this.startCountIn(this.clock.time());
		this.clock.play();
		this.resync();
		this.ui.playing = true;
	}

	pause() {
		this.clock.pause();
		this.ui.playing = false;
		this.countInUntil = null;
		this.clicks = [];
		this.silence();
	}

	toggle() {
		if (this.clock.playing) this.pause();
		else void this.play();
	}

	seek(t: number) {
		const d = this.prepared?.duration ?? 0;
		this.clock.seek(Math.max(0, Math.min(d, t)));
		this.countInUntil = null;
		this.clicks = [];
		this.matcher?.seek(this.clock.time());
		this.keeper?.reset(this.clock.time());
		this.waitScore?.reset();
		this.resync();
	}

	setLoop(loop: [number, number] | null) {
		this.loop = loop && loop[1] - loop[0] > 0.05 ? [Math.min(...loop), Math.max(...loop)] : null;
	}

	/** Nearest bar (or beat) to `t` on the piece's musical grid. */
	snap(t: number, to: 'bar' | 'beat' = 'bar'): number {
		let best = t;
		let distance = Infinity;
		for (const b of this.prepared?.beats ?? [])
			if ((to === 'beat' || b.bar) && Math.abs(b.time - t) < distance) {
				best = b.time;
				distance = Math.abs(b.time - t);
			}
		return best;
	}

	/** Start time of each bar. */
	barTimes(): number[] {
		return (this.prepared?.beats ?? []).filter((b) => b.bar).map((b) => b.time);
	}

	/** Sets the range to `n` bars from the bar nearest the playhead. */
	loopBars(n: number) {
		const bars = (this.prepared?.beats ?? []).filter((b) => b.bar).map((b) => b.time);
		const a = this.snap(this.clock.time());
		this.setLoop([a, bars[bars.indexOf(a) + n] ?? this.prepared?.duration ?? a]);
	}

	/** Called by gestures while dragging the notes. */
	scrubBy(dt: number) {
		if (this.clock.playing) this.pause();
		this.velocity = 0;
		this.seek(this.clock.time() + dt);
	}

	private async setView(view: View) {
		this.view = view;
		this.staff?.destroy();
		this.staff = null;
		this.staffHost.hidden = view === 'falling';
		if (view === 'falling') return;
		const { SheetRenderer, MixedRenderer } = await import('./renderers/sheet');
		if (this.destroyed || this.view !== view) return;
		const r = view === 'sheet' ? new SheetRenderer() : new MixedRenderer();
		await r.mount(this.staffHost);
		if (this.destroyed || this.view !== view) return r.destroy();
		if (this.prepared && this.score) r.setScore(this.prepared, this.range, this.score);
		this.staff = r;
	}

	private startCountIn(start: number) {
		const p = this.prepared!;
		const bar = p.beats.findLast((b) => b.bar && b.time <= start + 1e-6);
		const beats = p.beats.filter((b) => b.barIndex === (bar?.barIndex ?? 0)).length || 4;
		const beat = this.beatSeconds(start);
		this.clock.seek(start - beats * beat);
		this.countInUntil = start;
		this.clicks = Array.from({ length: beats }, (_, i) => ({
			time: start - (beats - i) * beat,
			accent: i === 0
		}));
	}

	private resync() {
		this.silence();
		const from = this.countInUntil ?? this.clock.time();
		this.nextToSchedule = this.prepared ? lowerBound(this.prepared.notes, from - 1e-6) : 0;
		this.nextBeat = this.prepared ? lowerBound(this.prepared.beats, from - 1e-6, (b) => b.time) : 0;
	}

	private silence() {
		audio.stopAll();
		midiOutput()?.sendAllNotesOff();
		this.midiOffs.clear();
	}

	private autoplays(n: PlayNote, o: PracticeOptions) {
		return n.part !== PART.ignore && !isPractised(n, o);
	}

	private schedule(t: number) {
		const p = this.prepared!;
		const o = this.options;
		const speed = this.clock.speed;
		let horizon = t + LOOKAHEAD * speed;
		const pending = this.matcher?.current;
		if (pending) horizon = Math.min(horizon, pending.start - 1e-4);
		while (this.nextBeat < p.beats.length && p.beats[this.nextBeat].time < horizon) {
			const b = p.beats[this.nextBeat++];
			if (prefs.metronome && b.time >= t - 0.05)
				audio.click((b.time - t) / speed, b.bar, prefs.metronomeVolume);
		}
		const out = prefs.autoToMidi ? midiOutput() : undefined;
		while (this.nextToSchedule < p.notes.length && p.notes[this.nextToSchedule].start < horizon) {
			const n = p.notes[this.nextToSchedule++];
			if (n.start < t - 0.05) continue;
			const auto = this.autoplays(n, o);
			const volume = auto ? prefs.autoVolume : n.part === PART.ignore ? 0 : prefs.guideVolume;
			if (volume <= 0) continue;
			const soft = p.soft.some((s) => s.start <= n.start && s.end > n.start) ? 0.75 : 1;
			const velocity = n.velocity * volume * soft;
			const delay = (n.start - t) / speed;
			const duration = (n.soundEnd - n.start) / speed;
			if (prefs.autoToPiano || !auto) audio.play(n.pitch, velocity, delay, duration);
			// ponytail: MIDI out gets pedal-extended durations instead of CC64 events; send CCs if a real piano sounds off.
			if (auto && out) {
				const at = performance.now() + delay * 1000;
				out.sendNoteOn(n.pitch, { rawAttack: Math.max(1, Math.round(velocity)), time: at });
				this.midiOffs.add(n.pitch, at + duration * 1000);
			}
		}
	}

	private countInClicks(t: number) {
		while (this.clicks.length && this.clicks[0].time < t + LOOKAHEAD) {
			const c = this.clicks.shift()!;
			if (c.time >= t - 0.02) audio.click((c.time - t) / this.clock.speed, c.accent, prefs.metronomeVolume);
		}
		if (this.countInUntil !== null && t >= this.countInUntil) this.countInUntil = null;
	}

	private frame(now: number) {
		const start = performance.now();
		const p = this.prepared;
		if (!p) return;

		const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
		this.lastFrame = now;
		if (!this.clock.playing && Math.abs(this.velocity) > 0.01) {
			this.seek(this.clock.time() + this.velocity * dt);
			this.velocity *= Math.pow(0.05, dt);
		}

		let t = this.clock.time();
		if (this.clock.playing && this.countInUntil === null) {
			if (this.loop && t >= this.loop[1]) {
				this.endRun(this.loop[1], false);
				if (!prefs.repeatRange) this.pause();
				this.seek(this.loop[0]);
				if (prefs.repeatRange && prefs.countIn) this.startCountIn(this.loop[0]);
				t = this.clock.time();
			} else if (t >= p.duration) {
				this.endRun(p.duration, true);
				this.pause();
				this.seek(p.duration);
				t = p.duration;
			}
		}

		if (this.clock.playing && this.countInUntil === null) this.keeper?.update(t);

		let waiting = false;
		if (this.matcher && this.countInUntil === null) {
			const hold = this.matcher.update(t);
			if (hold !== null && this.clock.playing) {
				this.clock.seek(hold);
				t = hold;
				waiting = true;
			}
		}

		if (this.clock.playing) {
			this.countInClicks(t);
			this.schedule(t);
		}
		const offs = this.midiOffs.flush(performance.now(), this.held);
		if (offs.length) midiOutput()?.sendNoteOff(offs);

		const expected = this.computeKeys(t, waiting);
		const view = this.listenOnly ? 'falling' : prefs.view;
		if (view !== this.view) void this.setView(view);
		this.staffHost.style.height = `${this.renderer.hitY}px`;
		const frame: Frame = {
			time: t,
			secondsPerScreen: this.secondsPerScreen,
			keys: this.keys,
			dimParts:
				this.listenOnly || prefs.mode === 'listen'
					? []
					: [PART.left, PART.right].filter((x) => !prefs.parts.includes(x)),
			loop: this.loop,
			showBeats: this.listenOnly || prefs.showBeats,
			showPedal: prefs.showPedal,
			showNoteNames: prefs.showNoteNames,
			view,
			notesOpacity: prefs.notesOpacity,
			timeSpacing: prefs.timeSpacing,
			expected
		};
		this.decorate?.(frame);
		this.renderer.render(frame);
		this.staff?.render(frame);
		for (const cb of this.onFrame) cb(t);

		this.frameTimes.push(performance.now() - start);
		if (now - this.lastUi > UI_INTERVAL) this.publish(now, t, waiting);
	}

	private get runStats(): RunStats | null {
		return (this.keeper ?? this.waitScore)?.stats ?? null;
	}

	private endRun(t: number, pieceEnd: boolean) {
		this.keeper?.update(t, true);
		const stats = this.runStats;
		if (!stats) return;
		const r = { ...stats };
		if (r.hits + r.misses === 0) return;
		const bars = this.barTimes();
		const counts = barCounts((this.keeper ?? this.waitScore)!.marks, bars);
		for (const cb of this.onRun) cb(r, counts, pieceEnd);
	}

	/** Sets key states; returns the awaited note indices, if shown. */
	private computeKeys(t: number, waiting: boolean): number[] | undefined {
		const keys = this.keys;
		keys.clear();
		const p = this.prepared!;
		const o = this.options;
		const end = lowerBound(p.notes, t + 1e-4);
		for (let i = lowerBound(p.notes, t - p.maxDuration); i < end; i++) {
			const n = p.notes[i];
			if (n.end > t && this.autoplays(n, o)) keys.set(n.pitch, 'auto');
		}
		const pending = this.matcher?.current;
		const shown = pending && (waiting || pending.start - t < 0.25);
		if (shown) for (const pitch of pending.pitches) keys.set(pitch, 'expected');
		for (const pitch of this.held) keys.set(pitch, 'user');
		const clock = performance.now() / 1000;
		for (const [pitch, f] of this.flashes) {
			if (f.until < clock) this.flashes.delete(pitch);
			else keys.set(pitch, f.kind === 'hit' ? 'hit' : 'wrong');
		}
		return shown ? pending.notes.map((n) => n.index) : undefined;
	}

	private publish(now: number, t: number, waiting: boolean) {
		const ft = this.frameTimes;
		const dt = now - this.lastUi;
		Object.assign(this.ui, {
			time: Math.max(0, t),
			playing: this.clock.playing,
			waiting,
			keyboardHeight: this.renderer.keyboardHeight,
			run: this.runStats && { ...this.runStats }
		});
		if (import.meta.env.DEV) {
			const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
			this.ui.stats = {
				fps: Math.round((ft.length * 1000) / dt),
				frameMs: +(ft.reduce((a, b) => a + b, 0) / Math.max(1, ft.length)).toFixed(2),
				notes: this.renderer.stats.visibleNotes,
				pool: this.renderer.stats.pool,
				heap: mem ? Math.round(mem.usedJSHeapSize / 1048576) : 0
			};
		}
		ft.length = 0;
		this.lastUi = now;
	}

	private onInput(e: InputEvent) {
		if (e.type === 'unplugged') {
			if (e.source === this.lastSource && this.clock.playing) this.pause();
			return;
		}
		if (e.type === 'pedal') {
			this.pedalDown = e.down;
			if (!e.down) {
				for (const pitch of this.pendingRelease) this.release(pitch);
				this.pendingRelease.clear();
			}
			return;
		}
		if (e.type === 'off') {
			this.held.delete(e.pitch);
			this.matcher?.noteOff(e.pitch);
			if (this.pedalDown) this.pendingRelease.add(e.pitch);
			else this.release(e.pitch);
			return;
		}
		this.held.add(e.pitch);
		this.midiOffs.take(e.pitch);
		this.lastSource = e.source;
		if (playMyNotes(e.source)) {
			void ensureAudio();
			this.sounding.get(e.pitch)?.();
			const stop = audio.play(e.pitch, e.velocity * prefs.myVolume, 0, null);
			if (stop) this.sounding.set(e.pitch, stop);
			this.pendingRelease.delete(e.pitch);
		}
		const t = this.clock.time();
		let fb: Feedback | null = null;
		if (this.matcher) {
			fb = this.matcher.noteOn(e.pitch, t);
			if (fb.kind === 'wrong') this.waitScore?.wrong(t);
		} else if (this.keeper)
			fb = { kind: this.keeper.noteOn(e.pitch, t) === 'wrong' ? 'wrong' : 'hit', pitch: e.pitch };
		if (fb) this.flashes.set(e.pitch, { kind: fb.kind, until: performance.now() / 1000 + FLASH });
	}

	private release(pitch: number) {
		this.sounding.get(pitch)?.();
		this.sounding.delete(pitch);
	}
}
