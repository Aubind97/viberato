import {
	Accidental,
	Annotation,
	Beam,
	Dot,
	Formatter,
	FretHandFinger,
	GhostNote,
	Modifier,
	Renderer as VexRenderer,
	Stave,
	StaveConnector,
	StaveNote,
	StaveTie,
	Voice,
	type RenderContext,
	type StemmableNote
} from 'vexflow/bravura';
import { notation, type Measure, type Notation, type NoteEvent } from '../core/notation';
import type { PlayNote, Prepared } from '../core/prepare';
import type { Frame, Renderer } from '../core/renderer';
import { PART, type Score } from '../core/score';
import { reportError } from '../log';

/** Distance between the treble and bass stave tops, and a whole grand staff, in VexFlow units. */
const STAFF_GAP = 90;
const SYSTEM_H = 220;
const TOP = 40;
const CLEFS = ['treble', 'bass'] as const;
/** CSS pixels kept clear for the practice page's top bar. */
const BAR_SPACE = 72;
const MARGIN = 30;
/** y of a stave's top and bottom line, relative to the stave's y. */
const LINES = [new Stave(0, 0, 10).getYForLine(0), new Stave(0, 0, 10).getYForLine(4)] as const;
const CURSOR_PAD = 12;
/** Time spacing: room a note head and its accidental need before the next onset. */
const MIN_GAP = 28;
// Note heads land 18 past their pinned x (Stave.padding 12, plus 6 in the map), so a line's end must too.
const TAIL = 22;

interface Drawn {
	ev: NoteEvent;
	note: StemmableNote;
	staff: 0 | 1;
	voice: number;
}

/** Time → x through the note heads, piecewise linear. */
class XMap {
	times: number[] = [];
	xs: number[] = [];
	add(t: number, x: number) {
		const i = this.times.length - 1;
		if (i >= 0 && Math.abs(this.times[i] - t) < 1e-6) this.xs[i] = Math.max(this.xs[i], x);
		else if (i < 0 || t > this.times[i]) {
			this.times.push(t);
			this.xs.push(x);
		}
	}
	at(t: number) {
		const { times, xs } = this;
		if (!times.length) return 0;
		if (t <= times[0]) return xs[0];
		let lo = 0;
		let hi = times.length - 1;
		if (t >= times[hi]) return xs[hi];
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1;
			if (times[mid] <= t) lo = mid;
			else hi = mid;
		}
		return xs[lo] + ((t - times[lo]) / (times[hi] - times[lo])) * (xs[hi] - xs[lo]);
	}
}

/** `bb/4` → `B♭`. */
const noteName = (key: string) =>
	key[0].toUpperCase() + key.slice(1, key.indexOf('/')).replace('#', '♯').replace('b', '♭');

function svgEl(tag: string, attrs: Record<string, string | number>, text?: string) {
	const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
	for (const [a, v] of Object.entries(attrs)) el.setAttribute(a, String(v));
	if (text) el.textContent = text;
	return el;
}

const timeSig = (m: Measure) => `${m.numerator}/${m.denominator}`;
const newTime = (n: Notation, i: number) => i === 0 || timeSig(n.measures[i - 1]) !== timeSig(n.measures[i]);

function makeNote(ev: NoteEvent, staff: 0 | 1, voice: number, voices: number): StemmableNote {
	const duration = ev.duration;
	if (ev.rest && voice === 1) return new GhostNote({ duration, dots: ev.dots });
	const clef = CLEFS[staff];
	const restKey = voices > 1 ? (staff === 0 ? 'd/5' : 'f/3') : staff === 0 ? 'b/4' : 'd/3';
	const note = new StaveNote({
		keys: ev.rest ? [restKey] : ev.keys,
		duration: ev.rest ? `${duration}r` : duration,
		dots: ev.dots,
		clef,
		...(voices > 1 ? { stemDirection: voice === 0 ? 1 : -1 } : { autoStem: true })
	});
	if (ev.dots) Dot.buildAndAttach([note], { all: true });
	const fingers = ev.fingers.filter((f) => f !== undefined);
	if (fingers.length === 1 && ev.keys.length === 1)
		note.addModifier(new Annotation(String(fingers[0])).setVerticalJustification(staff === 0 ? 1 : 3));
	else
		ev.fingers.forEach((f, i) => {
			if (f !== undefined)
				note.addModifier(new FretHandFinger(String(f)).setPosition(Modifier.Position.LEFT), i);
		});
	return note;
}

interface BuiltMeasure {
	voices: [Voice[], Voice[]];
	beams: Beam[];
	drawn: Drawn[];
}

function buildMeasure(m: Measure, key: string): BuiltMeasure {
	const drawn: Drawn[] = [];
	const beams: Beam[] = [];
	const voices = m.staves.map((staffVoices, staff) => {
		const vs = staffVoices.map((events, v) => {
			const notes = events.map((ev) => {
				const note = makeNote(ev, staff as 0 | 1, v, staffVoices.length);
				drawn.push({ ev, note, staff: staff as 0 | 1, voice: v });
				return note;
			});
			const voice = new Voice({ numBeats: m.numerator, beatValue: m.denominator })
				.setMode(Voice.Mode.SOFT)
				.addTickables(notes);
			beams.push(
				...Beam.generateBeams(
					notes.filter((n) => n instanceof StaveNote),
					{
						groups: Beam.getDefaultBeamGroups(timeSig(m)),
						maintainStemDirections: staffVoices.length > 1
					}
				)
			);
			return voice;
		});
		if (vs.length) Accidental.applyAccidentals(vs, key);
		return vs;
	}) as [Voice[], Voice[]];
	return { voices, beams, drawn };
}

function shortestGap(m: Measure, sec: (tick: number) => number) {
	const ticks = [...new Set(m.staves.flat(2).map((e) => e.tick)), m.tick + m.ticks].sort((a, b) => a - b);
	return Math.min(...ticks.slice(1).map((t, i) => sec(t) - sec(ticks[i])));
}

function minWidth(m: Measure, key: string) {
	const { voices } = buildMeasure(m, key);
	const all = voices.flat();
	const f = new Formatter();
	for (const vs of voices) if (vs.length) f.joinVoices(vs);
	return f.preCalculateMinTotalWidth(all) + 24;
}

/** Width of the clef/key/time header a measure starts with. */
function headerWidth(m: Measure, key: string, clef: boolean, time: boolean) {
	const s = new Stave(0, 0, 400);
	if (clef) s.addClef('treble').addKeySignature(key);
	if (time) s.addTimeSignature(timeSig(m));
	return s.getNoteStartX();
}

interface Placed {
	index: number;
	x: number;
	width: number;
	clef: boolean;
	time: boolean;
}

interface Line {
	placed: Placed[];
	/** Pins each note to an x (relative to the note area start) instead of VexFlow's spacing. */
	place?: (tick: number, noteStartX: number) => number;
}

/** Draws measures side by side on one grand staff at `y`, and maps time to note-head x. */
function drawSystem(
	ctx: RenderContext,
	n: Notation,
	{ placed, place }: Line,
	y: number,
	toSeconds: (tick: number) => number,
	ties: { pending: Map<string, StemmableNote> }
) {
	const drawn: Drawn[] = [];
	const map = new XMap();
	// Notes pending from an earlier system get only their incoming half tie here.
	const carried = new Set(ties.pending.values());
	for (const p of placed) {
		const m = n.measures[p.index];
		const staves = [new Stave(p.x, y, p.width), new Stave(p.x, y + STAFF_GAP, p.width)];
		staves.forEach((s, i) => {
			if (p.clef) s.addClef(CLEFS[i]).addKeySignature(n.key);
			if (p.time) s.addTimeSignature(timeSig(m));
		});
		const start = Math.max(...staves.map((s) => s.getNoteStartX()));
		for (const s of staves) s.setNoteStartX(start).setContext(ctx).draw();
		const [t, b] = staves;
		if (p.clef) {
			new StaveConnector(t, b).setType('brace').setContext(ctx).draw();
			new StaveConnector(t, b).setType('singleLeft').setContext(ctx).draw();
		}
		new StaveConnector(t, b).setType('singleRight').setContext(ctx).draw();

		const built = buildMeasure(m, n.key);
		const voices = built.voices;
		const f = new Formatter();
		for (const vs of voices) if (vs.length) f.joinVoices(vs);
		f.format(voices.flat(), Math.max(10, t.getNoteEndX() - start - 12));
		if (place) for (const d of built.drawn) d.note.getTickContext().setX(place(d.ev.tick, start));
		voices.forEach((vs, i) => vs.forEach((v) => v.draw(ctx, staves[i])));
		for (const beam of built.beams) beam.setContext(ctx).draw();

		for (const d of built.drawn) {
			drawn.push(d);
			map.add(toSeconds(d.ev.tick), d.note.getAbsoluteX() + 6);
		}
		// Ties: link each tied event to the next event of the same voice, across measures.
		for (const { ev, note, staff, voice } of built.drawn) {
			const k = `${staff}/${voice}`;
			const from = ties.pending.get(k);
			if (from && !ev.rest) {
				const idx = ev.keys.map((_, i) => i);
				const firstNote = carried.has(from) ? undefined : from;
				new StaveTie({ firstNote, lastNote: note, firstIndexes: idx, lastIndexes: idx })
					.setContext(ctx)
					.draw();
			}
			ties.pending.delete(k);
			if (ev.tie) ties.pending.set(k, note);
		}
	}
	for (const first of ties.pending.values())
		if (!carried.has(first)) {
			const idx = first.getKeys().map((_, i) => i);
			new StaveTie({ firstNote: first, firstIndexes: idx, lastIndexes: idx }).setContext(ctx).draw();
		}
	const last = placed.at(-1)!;
	const lastM = n.measures[last.index];
	map.add(toSeconds(lastM.tick + lastM.ticks), last.x + last.width - 4);
	return { drawn, map };
}

/** Index → note-head groups, for highlighting the awaited notes. */
function indexElements(drawn: Drawn[]) {
	const out = new Map<number, Element[]>();
	for (const d of drawn)
		for (const i of d.ev.indices) {
			const el = d.note.getSVGElement();
			if (el) out.set(i, [...(out.get(i) ?? []), el]);
		}
	return out;
}

async function fontsReady() {
	await document.fonts.load('30px Bravura');
	await document.fonts.ready;
}

/** Shared host: an SVG layer above the keyboard, laid out again when the size or score changes. */
abstract class StaffRenderer implements Renderer {
	protected el!: HTMLElement;
	protected root = document.createElement('div');
	protected n: Notation | null = null;
	protected prepared: Prepared | null = null;
	protected byIndex = new Map<number, Element[]>();
	protected scale = 1;
	protected timeSpacing = false;
	private observer?: ResizeObserver;
	private dirty = true;
	private highlighted: Element[] = [];
	private expectedKey = '';
	private destroyed = false;
	stats = { visibleNotes: 0, pool: 0 };

	async mount(el: HTMLElement) {
		this.el = el;
		await fontsReady();
		if (this.destroyed) return;
		this.root.className = 'staff-view';
		el.append(this.root);
		this.observer = new ResizeObserver(() => (this.dirty = true));
		this.observer.observe(el);
	}

	setScore(prepared: Prepared, _range: [number, number], score: Score) {
		this.prepared = prepared;
		this.n = notation(score);
		this.dirty = true;
	}

	render(f: Frame) {
		if (!this.n || !this.prepared || !this.el?.clientWidth || !this.el.clientHeight) return;
		if (this.dirty || f.timeSpacing !== this.timeSpacing) {
			this.dirty = false;
			this.timeSpacing = f.timeSpacing;
			this.highlighted = [];
			this.expectedKey = '';
			this.root.replaceChildren();
			try {
				this.layout();
			} catch (e) {
				// A throw here would stop the engine's frame loop; drop the score instead.
				this.n = null;
				reportError('Score layout', e);
				return;
			}
		}
		this.frame(f);
		const key = f.expected?.join() ?? '';
		if (key !== this.expectedKey) {
			this.expectedKey = key;
			for (const e of this.highlighted) e.classList.remove('expected');
			this.highlighted = (f.expected ?? []).flatMap((i) => this.byIndex.get(i) ?? []);
			for (const e of this.highlighted) e.classList.add('expected');
		}
	}

	retheme() {}

	destroy() {
		this.destroyed = true;
		this.observer?.disconnect();
		this.root.remove();
	}

	protected context(width: number, height: number) {
		const host = document.createElement('div');
		this.root.append(host);
		const r = new VexRenderer(host, VexRenderer.Backends.SVG);
		r.resize(width * this.scale, height * this.scale);
		const ctx = r.getContext();
		ctx.scale(this.scale, this.scale);
		ctx.setFillStyle('currentColor');
		ctx.setStrokeStyle('currentColor');
		return { host, ctx };
	}

	protected seconds = (tick: number) => this.prepared!.map.toSeconds(tick);

	protected abstract layout(): void;
	protected abstract frame(f: Frame): void;
}

/** A printed-score view: grand-staff systems wrapped to the width, with a cursor on the current one. */
export class SheetRenderer extends StaffRenderer {
	protected systems: { y: number; t0: number; map: XMap; drawn: Drawn[] }[] = [];
	protected page!: HTMLElement;
	private cursor!: HTMLElement;
	private cursorHeight = '';
	private current = -1;

	protected layout() {
		const n = this.n!;
		const { clientWidth: w, clientHeight: h } = this.el;
		const free = h - BAR_SPACE;
		Object.assign(this.root.style, { top: `${BAR_SPACE}px`, overflow: 'hidden' });
		this.scale = Math.min(1.5, Math.max(0.8, free / (SYSTEM_H * 2.1)));
		const width = w / this.scale - MARGIN - 10;
		const mins = n.measures.map((m) => Math.max(minWidth(m, n.key) * 1.2, 45 * m.numerator));
		const lines = this.timeSpacing ? this.timeLines(width, mins) : this.printedLines(width, mins);

		const height = TOP + lines.length * SYSTEM_H;
		const { host, ctx } = this.context(width + MARGIN + 10, height);
		this.page = host;
		this.page.className = 'staff-page';
		const ties = { pending: new Map<string, StemmableNote>() };
		this.systems = lines.map((l, i) => {
			const y = TOP + i * SYSTEM_H;
			const s = drawSystem(ctx, n, l, y, this.seconds, ties);
			return { y, t0: this.seconds(n.measures[l.placed[0].index].tick), map: s.map, drawn: s.drawn };
		});
		this.byIndex = indexElements(this.systems.flatMap((s) => s.drawn));
		const box = host.querySelector('svg')!.getBBox();
		this.page.style.left = `${Math.max(0, w / 2 - (box.x + box.width / 2) * this.scale)}px`;
		this.cursor = document.createElement('div');
		this.cursor.className = 'staff-cursor';
		this.page.append(this.cursor);
		this.cursorHeight = '';
		this.current = -1;
	}

	private printedLines(width: number, mins: number[]): Line[] {
		const n = this.n!;
		const lines: Placed[][] = [];
		let line: Placed[] = [];
		let x = MARGIN;
		n.measures.forEach((m, i) => {
			const time = newTime(n, i);
			const first = !line.length;
			const need = mins[i] + headerWidth(m, n.key, first, time) - 10;
			if (!first && x + need > width) {
				lines.push(line);
				line = [];
				x = MARGIN;
				const header = headerWidth(m, n.key, true, time) - 10;
				line.push({ index: i, x, width: mins[i] + header, clef: true, time });
				x += mins[i] + header;
				return;
			}
			line.push({ index: i, x, width: need, clef: first, time });
			x += need;
		});
		if (line.length) lines.push(line);
		// Justify every full line; the last one keeps its natural width unless it is nearly full.
		lines.forEach((l, i) => {
			const used = l.reduce((s, p) => s + p.width, 0);
			if (i === lines.length - 1 && used < width * 0.7) return;
			const k = width / used;
			let at = MARGIN;
			for (const p of l) {
				p.x = at;
				p.width *= k;
				at += p.width;
			}
		});
		return lines.map((placed) => ({ placed }));
	}

	/** One px-per-second for the whole piece, so the cursor moves at a constant speed. */
	private timeLines(width: number, mins: number[]): Line[] {
		const n = this.n!;
		const sec = this.seconds;
		const span = (m: Measure) => sec(m.tick + m.ticks) - sec(m.tick);
		const end = (i: number) => n.measures[i].tick + n.measures[i].ticks;
		const right = MARGIN + width - 10;
		const barToNote = new Stave(0, 0, 100).getNoteStartX() + 4;
		const timeWidth = (i: number) =>
			headerWidth(n.measures[i], n.key, false, true) - headerWidth(n.measures[i], n.key, false, false);
		const pps = Math.max(
			...n.measures.map((m, i) => Math.max(mins[i] / span(m), MIN_GAP / shortestGap(m, sec)))
		);
		const lines: Line[] = [];
		for (let i = 0; i < n.measures.length;) {
			const t0 = sec(n.measures[i].tick);
			const x0 = MARGIN + headerWidth(n.measures[i], n.key, true, newTime(n, i)) + 4;
			// Only a bar longer than a whole line is squeezed, and it gets that line to itself.
			const k = Math.min(pps, (right - TAIL - x0) / span(n.measures[i]));
			const xAt = (tick: number, shift: number) => x0 + (sec(tick) - t0) * k + shift;
			const starts: number[] = [];
			const shifts: number[] = [];
			const placed: Placed[] = [];
			let shift = 0;
			do {
				const m = n.measures[i];
				const time = newTime(n, i);
				const x = placed.length ? xAt(m.tick, shift) - barToNote : MARGIN;
				// A mid-line time signature pushes the rest of the line right by its width.
				if (placed.length && time) shift += timeWidth(i);
				starts.push(m.tick);
				shifts.push(shift);
				placed.push({ index: i, x, width: xAt(end(i), shift) - barToNote - x, clef: !placed.length, time });
				i++;
			} while (
				i < n.measures.length &&
				xAt(end(i), shift + (newTime(n, i) ? timeWidth(i) : 0)) + TAIL <= right
			);
			const last = placed.at(-1)!;
			last.width = xAt(end(last.index), shift) + TAIL - last.x;
			lines.push({
				placed,
				place: (tick, start) => xAt(tick, shifts[starts.findLastIndex((t) => t <= tick)]) - start
			});
		}
		return lines;
	}

	protected frame(f: Frame) {
		let s = this.systems.findLastIndex((x) => x.t0 <= f.time + 1e-6);
		if (s < 0) s = 0;
		const sys = this.systems[s];
		const [first, last] = LINES;
		if (s !== this.current) {
			// Keep the current grand staff centred in the visible area.
			this.current = s;
			const middle = (sys.y + (first + STAFF_GAP + last) / 2) * this.scale;
			this.page.style.transform = `translateY(${(this.el.clientHeight - BAR_SPACE) / 2 - middle}px)`;
		}
		const both = f.dimParts.length !== 1;
		const top = sys.y + first - CURSOR_PAD + (both || f.dimParts.includes(PART.left) ? 0 : STAFF_GAP);
		const bottom = sys.y + last + CURSOR_PAD + (both || f.dimParts.includes(PART.right) ? STAFF_GAP : 0);
		const x = sys.map.at(f.time) * this.scale;
		const height = `${(bottom - top) * this.scale}px`;
		if (height !== this.cursorHeight) this.cursor.style.height = this.cursorHeight = height;
		this.cursor.style.transform = `translate(${x - 8}px, ${top * this.scale}px)`;
	}
}

export class MixedRenderer extends SheetRenderer {
	private look = '';

	protected layout() {
		super.layout();
		this.look = '';
		const notes = new Map(this.prepared!.notes.map((pn) => [pn.index, pn]));
		const bars = svgEl('g', { class: 'staff-bars' });
		this.page.querySelector('svg')!.prepend(bars);
		const held = new Map<string, PlayNote>();
		for (const { t0, map, drawn } of this.systems) {
			const continued = new Set<PlayNote>();
			for (const d of drawn) {
				if (d.ev.rest || !(d.note instanceof StaveNote)) continue;
				const ys = d.note.getYs();
				const bar = (pn: PlayNote, from: number) => {
					const k = d.ev.pitches.indexOf(pn.pitch);
					if (k < 0) return;
					// The map clamps to the line's end, so a note held past it is cut there.
					const x0 = map.at(from);
					const width = Math.max(8, map.at(pn.end) - x0);
					const hand = pn.part === PART.left ? 'left' : 'right';
					bars.append(
						svgEl('rect', { x: x0, y: ys[k] - 4.5, width, height: 9, rx: 4.5, class: `bar-${hand}` })
					);
					if (width >= 24)
						bars.append(
							svgEl(
								'text',
								{ x: x0 + 10, y: ys[k], class: `bar-label label-${hand}` },
								noteName(d.ev.keys[k])
							)
						);
				};
				for (const index of d.ev.indices) {
					const pn = notes.get(index);
					if (!pn) continue;
					held.set(`${d.staff}/${d.voice}/${pn.pitch}`, pn);
					bar(pn, pn.start);
				}
				// Tied continuations carry no indices; one that opens a line restarts its note's bar there.
				if (!d.ev.indices.length)
					for (const pitch of d.ev.pitches) {
						const pn = held.get(`${d.staff}/${d.voice}/${pitch}`);
						if (!pn || pn.start >= t0 - 1e-6 || pn.end <= t0 || continued.has(pn)) continue;
						continued.add(pn);
						bar(pn, t0);
					}
			}
		}
	}

	protected frame(f: Frame) {
		super.frame(f);
		const look = `${f.notesOpacity}/${f.showNoteNames}`;
		if (look === this.look) return;
		this.look = look;
		this.page.style.setProperty('--notes-opacity', String(f.notesOpacity));
		this.page.classList.toggle('no-names', !f.showNoteNames);
	}
}
