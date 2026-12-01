import {
	Accidental,
	BarlineType,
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
import type { Prepared } from '../core/prepare';
import type { Frame, Renderer } from '../core/renderer';
import { PART, type Score } from '../core/score';

/** Distance between the treble and bass stave tops, and a whole grand staff, in VexFlow units. */
const STAFF_GAP = 90;
const SYSTEM_H = 220;
const TOP = 40;
const CLEFS = ['treble', 'bass'] as const;
/** CSS pixels kept clear for the practice page's top bar. */
const BAR_SPACE = 72;
const MARGIN = 30;

interface Drawn {
	ev: NoteEvent;
	note: StemmableNote;
	staff: 0 | 1;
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
const tickOf = (m: Measure) => m.tick;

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
				drawn.push({ ev, note, staff: staff as 0 | 1 });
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

/**
 * Draws measures side by side on one grand staff at `y`, and records each event's
 * note-head x in `map` and each note index's elements in `byIndex`.
 */
function drawSystem(
	ctx: RenderContext,
	n: Notation,
	placed: Placed[],
	y: number,
	toSeconds: (tick: number) => number,
	ties: { pending: Map<string, StemmableNote> },
	/** Pins each note to an x (relative to the note area start) instead of VexFlow's spacing. */
	place?: (tick: number, noteStartX: number) => number
) {
	const drawn: Drawn[] = [];
	const map = new XMap();
	const tieList: StaveTie[] = [];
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
		m.staves.forEach((staffVoices, staff) =>
			staffVoices.forEach((events, v) =>
				events.forEach((ev) => {
					const note = built.drawn.find((d) => d.ev === ev)!.note;
					const k = `${staff}/${v}`;
					const from = ties.pending.get(k);
					if (from && !ev.rest) {
						const idx = ev.keys.map((_, i) => i);
						tieList.push(
							new StaveTie({ firstNote: from, lastNote: note, firstIndexes: idx, lastIndexes: idx })
						);
					}
					ties.pending.delete(k);
					if (ev.tie) ties.pending.set(k, note);
				})
			)
		);
	}
	for (const tie of tieList) {
		// A tie whose first note is on an earlier system is drawn as an incoming half tie.
		if (!drawn.some((d) => d.note === tie.getNotes().firstNote)) {
			const { lastNote, lastIndexes } = tie.getNotes();
			new StaveTie({ lastNote, firstIndexes: lastIndexes, lastIndexes }).setContext(ctx).draw();
		} else tie.setContext(ctx).draw();
	}
	for (const first of ties.pending.values())
		if (drawn.some((d) => d.note === first)) {
			const idx = first.getKeys().map((_, i) => i);
			new StaveTie({ firstNote: first, firstIndexes: idx, lastIndexes: idx }).setContext(ctx).draw();
		}
	const last = placed.at(-1)!;
	const lastM = n.measures[last.index];
	map.add(toSeconds(tickOf(lastM) + lastM.ticks), last.x + last.width - 4);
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
		if (this.dirty || this.needsLayout(f)) {
			this.dirty = false;
			this.highlighted = [];
			this.expectedKey = '';
			this.root.replaceChildren();
			this.layout(f);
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
		return { host, ctx, svg: host.querySelector('svg')! };
	}

	protected seconds = (tick: number) => this.prepared!.map.toSeconds(tick);

	protected needsLayout(_f: Frame) {
		return false;
	}
	protected abstract layout(f: Frame): void;
	protected abstract frame(f: Frame): void;
}

/** A printed-score view: grand-staff systems wrapped to the width, a cursor, and page turns. */
export class SheetRenderer extends StaffRenderer {
	private systems: { y: number; t0: number; map: XMap }[] = [];
	private page!: HTMLElement;
	private cursor!: HTMLElement;
	private current = -1;

	protected layout() {
		const n = this.n!;
		const { clientWidth: w, clientHeight: h } = this.el;
		const free = h - BAR_SPACE;
		Object.assign(this.root.style, { top: `${BAR_SPACE}px`, overflow: 'hidden' });
		this.scale = Math.min(1.5, Math.max(0.8, free / (SYSTEM_H * 2.1)));
		const width = w / this.scale - MARGIN - 10;
		const mins = n.measures.map((m) => Math.max(minWidth(m, n.key) * 1.2, 45 * m.numerator));
		const lines: Placed[][] = [];
		let line: Placed[] = [];
		let x = MARGIN;
		n.measures.forEach((m, i) => {
			const time = i === 0 || timeSig(n.measures[i - 1]) !== timeSig(m);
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

		const height = TOP + lines.length * SYSTEM_H;
		const { host, ctx } = this.context(width + MARGIN + 10, height);
		this.page = host;
		this.page.className = 'staff-page';
		const ties = { pending: new Map<string, StemmableNote>() };
		const drawn: Drawn[] = [];
		this.systems = lines.map((l, i) => {
			const y = TOP + i * SYSTEM_H;
			const s = drawSystem(ctx, n, l, y, this.seconds, ties);
			drawn.push(...s.drawn);
			return { y: y - TOP / 2, t0: this.seconds(n.measures[l[0].index].tick), map: s.map };
		});
		this.byIndex = indexElements(drawn);
		this.cursor = document.createElement('div');
		this.cursor.className = 'staff-cursor';
		this.cursor.style.height = `${(STAFF_GAP + 60) * this.scale}px`;
		this.page.append(this.cursor);
		this.current = -1;
	}

	protected frame(f: Frame) {
		let s = this.systems.findLastIndex((x) => x.t0 <= f.time + 1e-6);
		if (s < 0) s = 0;
		const sys = this.systems[s];
		if (s !== this.current) {
			// Keep the current grand staff centred in the visible area.
			this.current = s;
			const middle = (sys.y + TOP / 2 + (STAFF_GAP + 40) / 2) * this.scale;
			this.page.style.transform = `translateY(${(this.el.clientHeight - BAR_SPACE) / 2 - middle}px)`;
		}
		const x = sys.map.at(f.time) * this.scale;
		this.cursor.style.transform = `translate(${x - 8}px, ${(sys.y + TOP / 2 - 10) * this.scale}px)`;
	}
}

/** Score on one scrolling grand staff; duration bars on each note's line reach a fixed hit line. */
export class MixedRenderer extends StaffRenderer {
	private map = new XMap();
	private strip!: HTMLElement;
	private hitX = 0;
	private secondsPerScreen = 0;

	protected needsLayout(f: Frame) {
		return f.secondsPerScreen !== this.secondsPerScreen;
	}

	protected layout(f: Frame) {
		const n = this.n!;
		const p = this.prepared!;
		const { clientWidth: w, clientHeight: h } = this.el;
		this.secondsPerScreen = f.secondsPerScreen;
		this.scale = Math.min(1.6, Math.max(0.8, (h - BAR_SPACE) / (SYSTEM_H + 40)));
		const header = headerWidth(n.measures[0], n.key, true, true) + 10;
		// The fixed clefs end on the hit line and hide the music already played.
		this.hitX = Math.max(w / 3, (MARGIN + header + 20) * this.scale);
		const pps = (w - this.hitX) / this.scale / f.secondsPerScreen;
		// x is proportional to time everywhere, so the staff scrolls at a constant speed.
		// ponytail: time-signature changes after the first bar are not drawn here; draw them above the staff if needed.
		const pad = new Stave(0, 0, 100).getNoteStartX() + 4;
		const xAt = (tick: number) => header + this.seconds(tick) * pps;
		const placed: Placed[] = n.measures.map((m, i) => ({
			index: i,
			x: xAt(m.tick),
			width: xAt(m.tick + m.ticks) - xAt(m.tick),
			clef: false,
			time: false
		}));
		const x = xAt(n.measures.at(-1)!.tick + n.measures.at(-1)!.ticks);
		const y = (BAR_SPACE + (h - BAR_SPACE) / 2) / this.scale - SYSTEM_H / 2 + TOP;
		const { host, ctx, svg } = this.context(x + 40, h / this.scale);
		this.strip = host;
		this.strip.className = 'staff-strip';
		const bars = document.createElementNS('http://www.w3.org/2000/svg', 'g');
		bars.setAttribute('class', 'staff-bars');
		svg.prepend(bars);
		const s = drawSystem(
			ctx,
			n,
			placed,
			y,
			this.seconds,
			{ pending: new Map() },
			(tick, start) => xAt(tick) + pad - start
		);
		this.map = s.map;
		this.byIndex = indexElements(s.drawn);

		for (const d of s.drawn) {
			if (d.ev.rest || !(d.note instanceof StaveNote)) continue;
			const ys = d.note.getYs();
			d.ev.indices.forEach((index) => {
				const pn = p.notes.find((x) => x.index === index);
				const k = d.ev.pitches.indexOf(pn?.pitch ?? -1);
				if (!pn || k < 0) return;
				const x0 = this.map.at(pn.start);
				const width = Math.max(8, this.map.at(pn.end) - x0);
				const hand = pn.part === PART.left ? 'left' : 'right';
				bars.append(
					svgEl('rect', { x: x0, y: ys[k] - 4.5, width, height: 9, rx: 4.5, class: `bar-${hand}` })
				);
				if (width >= 24)
					bars.append(
						svgEl('text', { x: x0 + 10, y: ys[k], class: `bar-label label-${hand}` }, noteName(d.ev.keys[k]))
					);
			});
		}

		// Fixed panel left of the hit line: blank, then the clefs, key and time just before the line.
		const panel = this.hitX / this.scale - 10;
		const clefs = header + 10;
		const head = this.context(panel, h / this.scale);
		head.host.className = 'staff-header';
		const staves = CLEFS.map((clef, i) =>
			new Stave(panel - clefs, y + i * STAFF_GAP, clefs)
				.addClef(clef)
				.addKeySignature(n.key)
				.addTimeSignature(timeSig(n.measures[0]))
				.setEndBarType(BarlineType.NONE)
				.setContext(head.ctx)
		);
		for (const st of staves) st.draw();
		new StaveConnector(staves[0], staves[1]).setType('brace').setContext(head.ctx).draw();
		new StaveConnector(staves[0], staves[1]).setType('singleLeft').setContext(head.ctx).draw();
		const line = document.createElement('div');
		line.className = 'staff-hitline';
		line.style.left = `${this.hitX}px`;
		this.root.append(line);
	}

	protected frame(f: Frame) {
		this.strip.style.setProperty('--notes-opacity', String(f.notesOpacity));
		this.strip.classList.toggle('no-names', !f.showNoteNames);
		this.strip.style.transform = `translateX(${this.hitX - this.map.at(f.time) * this.scale}px)`;
	}
}
