import {
	Application,
	BitmapText,
	Container,
	Graphics,
	NineSliceSprite,
	Sprite,
	Text,
	Texture
} from 'pixi.js';
import { lowerBound, type PlayNote, type Prepared } from '#lib/core/prepare.ts';
import type { Frame, KeyState, Renderer } from '#lib/core/renderer.ts';

type View = Pick<Frame, 'time' | 'secondsPerScreen'>;
import { PART } from '#lib/core/score.ts';
import { BLACK_HEIGHT, keyLayout, noteName, pitchClassName, type KeyRect } from '#lib/instruments/piano.ts';
import { readRenderColors, type RenderColors } from '#lib/theme.ts';

const KEYBOARD_RATIO = 5.5; // white key height / width
const MAX_KEYBOARD_SHARE = 0.24;
const PEDAL_ALPHA = 0.14;
const LABEL_FONT = 24;
const RADIUS = 5;

/** A pool of display objects: reused every frame, never re-created, so no GC during playback. */
class Pool<T extends Container> {
	private items: T[] = [];
	private used = 0;
	constructor(
		private parent: Container,
		private make: () => T
	) {}
	next(): T {
		const item = this.items[this.used] ?? this.items[this.items.push(this.parent.addChild(this.make())) - 1];
		this.used++;
		item.visible = true;
		return item;
	}
	reset() {
		this.used = 0;
	}
	hideRest() {
		for (let i = this.used; i < this.items.length; i++) this.items[i].visible = false;
	}
	get size() {
		return this.items.length;
	}
	get count() {
		return this.used;
	}
}

const luma = (c: number) => (0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255)) / 255;
const MID_GREY = 0x8a857a;

function mix(a: number, b: number, t: number): number {
	const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
	return ch(16) | ch(8) | ch(0);
}

export class FallingNotesRenderer implements Renderer {
	app = new Application();
	private el!: HTMLElement;
	private colors!: RenderColors;
	private prepared: Prepared | null = null;
	private range: [number, number] = [21, 108];
	private keys: KeyRect[] = [];
	private keyByPitch: (KeyRect | undefined)[] = [];
	private keySprites = new Map<number, Sprite>();
	private noteTexture!: Texture;
	private bg = new Container();
	private notesLayer = new Container();
	private fg = new Container();
	private keyboard = new Container();
	private lines!: Pool<Sprite>;
	private notes!: Pool<NineSliceSprite>;
	private overlay!: Pool<Sprite>;
	private labels!: Pool<BitmapText>;
	private labelsLayer = new Container();
	private splitHandle = new Container();
	private splitPill!: NineSliceSprite;
	private splitLabel = new Text({
		text: '',
		style: { fontFamily: 'system-ui, sans-serif', fontSize: 13, fontWeight: '700', fill: 0xffffff }
	});
	private observer?: ResizeObserver;
	private dirtyLayout = true;
	stats = { visibleNotes: 0, pool: 0 };

	/** Height of the note area (above the keyboard), in CSS pixels. */
	hitY = 0;
	keyboardHeight = 0;

	private destroyed = false;
	private ready = false;

	async mount(el: HTMLElement) {
		this.el = el;
		await this.app.init({
			preference: 'webgl',
			antialias: false,
			resolution: Math.min(devicePixelRatio, 2),
			autoDensity: true,
			width: el.clientWidth,
			height: el.clientHeight,
			autoStart: false
		});
		this.ready = true;
		// Unmounted while Pixi was initialising: finish the teardown now.
		if (this.destroyed) return this.destroy();
		this.app.ticker.stop();
		el.append(this.app.canvas);
		this.app.canvas.style.display = 'block';
		this.app.stage.addChild(
			this.bg,
			this.notesLayer,
			this.labelsLayer,
			this.fg,
			this.splitHandle,
			this.keyboard
		);
		// White fill with a grey inner edge: once tinted, every note gets an edge darker than its own colour.
		const rounded = new Graphics()
			.roundRect(0, 0, RADIUS * 4, RADIUS * 4, RADIUS)
			.fill(0xffffff)
			.stroke({ width: 1.5, color: 0x8c8c8c, alignment: 1 });
		this.noteTexture = this.app.renderer.generateTexture({ target: rounded, resolution: 2 });
		const white = () => new Sprite(Texture.WHITE);
		this.lines = new Pool(this.bg, white);
		this.notes = new Pool(
			this.notesLayer,
			() =>
				new NineSliceSprite({
					texture: this.noteTexture,
					leftWidth: RADIUS,
					rightWidth: RADIUS,
					topHeight: RADIUS,
					bottomHeight: RADIUS
				})
		);
		this.overlay = new Pool(this.fg, white);
		this.labels = new Pool(
			this.labelsLayer,
			() =>
				new BitmapText({
					text: '',
					style: {
						fontFamily: 'system-ui, sans-serif',
						fontSize: LABEL_FONT,
						fontWeight: '700',
						fill: 0xffffff
					}
				})
		);
		this.splitPill = new NineSliceSprite({
			texture: this.noteTexture,
			leftWidth: RADIUS,
			rightWidth: RADIUS,
			topHeight: RADIUS,
			bottomHeight: RADIUS
		});
		this.splitHandle.addChild(this.splitPill, this.splitLabel);
		this.splitHandle.visible = false;
		this.retheme();
		this.observer = new ResizeObserver(() => {
			this.app.renderer.resize(el.clientWidth, el.clientHeight);
			this.dirtyLayout = true;
		});
		this.observer.observe(el);
	}

	retheme() {
		this.colors = readRenderColors();
		this.app.renderer.background.color = this.colors['roll-bg'];
		this.dirtyLayout = true;
	}

	setScore(prepared: Prepared, range: [number, number]) {
		this.prepared = prepared;
		if (range[0] !== this.range[0] || range[1] !== this.range[1]) this.dirtyLayout = true;
		this.range = range;
	}

	get width() {
		return this.app.screen.width;
	}
	get height() {
		return this.app.screen.height;
	}

	private layout() {
		this.dirtyLayout = false;
		const { width, height } = this;
		this.keys = keyLayout(this.range, width);
		this.keyByPitch = [];
		for (const k of this.keys) this.keyByPitch[k.pitch] = k;
		const unit = this.keys.find((k) => !k.black)?.w ?? 20;
		this.keyboardHeight = Math.round(Math.min(unit * KEYBOARD_RATIO, height * MAX_KEYBOARD_SHARE));
		this.hitY = height - this.keyboardHeight;

		this.keyboard.removeChildren().forEach((c) => c.destroy());
		this.keySprites.clear();
		const c = this.colors;
		const edge = new Sprite(Texture.WHITE);
		Object.assign(edge, { x: 0, y: this.hitY, width, height: this.keyboardHeight, tint: c['key-edge'] });
		this.keyboard.addChild(edge);
		for (const black of [false, true]) {
			for (const k of this.keys.filter((k) => k.black === black)) {
				const s = new Sprite(Texture.WHITE);
				s.x = k.x + (black ? 0 : 0.5);
				s.y = this.hitY;
				s.width = k.w - (black ? 0 : 1);
				s.height = black ? this.keyboardHeight * BLACK_HEIGHT : this.keyboardHeight;
				s.tint = black ? c['key-black'] : c['key-white'];
				this.keySprites.set(k.pitch, s);
				this.keyboard.addChild(s);
			}
		}
		const hitline = new Sprite(Texture.WHITE);
		Object.assign(hitline, { x: 0, y: this.hitY - 1, width, height: 2, tint: c.hitline });
		this.keyboard.addChild(hitline);
	}

	pps(f: View) {
		return this.hitY / f.secondsPerScreen;
	}
	yAt(t: number, f: View) {
		return this.hitY - (t - f.time) * this.pps(f);
	}
	timeAt(y: number, f: View) {
		return f.time + (this.hitY - y) / this.pps(f);
	}
	/** Pitch under x (black keys win in their upper part), or null. */
	pitchAt(x: number, y = 0): number | null {
		const black = this.keys.find((k) => k.black && x >= k.x && x < k.x + k.w);
		if (black && (y < this.hitY || y < this.hitY + this.keyboardHeight * BLACK_HEIGHT)) return black.pitch;
		return this.keys.find((k) => !k.black && x >= k.x && x < k.x + k.w)?.pitch ?? null;
	}
	noteAt(x: number, y: number, f: View): PlayNote | null {
		const t = this.timeAt(y, f);
		// Black-key notes sit over white-key note edges: try the black key under x first, then the white one.
		const under = this.keys.filter((k) => x >= k.x && x < k.x + k.w).sort((a, b) => +b.black - +a.black);
		for (const k of under) {
			const n = this.prepared?.notes.find((n) => n.pitch === k.pitch && n.start <= t && n.end >= t);
			if (n) return n;
		}
		return null;
	}

	private keyTint(pitch: number, state: KeyState | undefined, base: number): number {
		const c = this.colors;
		switch (state) {
			case 'user':
				return c['key-pressed'];
			case 'hit':
				return c.hit;
			case 'wrong':
				return c.miss;
			case 'auto':
				return mix(base, this.highlight(pitch, base), 0.7);
			case 'expected':
				return mix(base, this.highlight(pitch, base), 0.5);
			default:
				return base;
		}
	}

	private lastFrame: Frame | null = null;
	private partOfPitch(pitch: number): number {
		const f = this.lastFrame;
		if (!f || !this.prepared) return PART.right;
		const ns = this.prepared.notes;
		for (
			let i = lowerBound(ns, f.time + 0.05) - 1;
			i >= 0 && ns[i].start > f.time - this.prepared.maxDuration;
			i--
		)
			if (ns[i].pitch === pitch && ns[i].end >= f.time - 0.05) return ns[i].part;
		return PART.right;
	}

	/** The hand's colour, or grey when it would vanish on this key (left hand on a black key). */
	private highlight(pitch: number, key: number) {
		const color = this.partColor(this.partOfPitch(pitch));
		return Math.abs(luma(color) - luma(key)) < 0.12 ? MID_GREY : color;
	}

	private partColor(part: number) {
		const c = this.colors;
		return part === PART.left ? c['note-left'] : part === PART.right ? c['note-right'] : c['note-ignore'];
	}

	private label(text: string, note: NineSliceSprite, color: number) {
		const l = this.labels.next();
		if (l.text !== text) l.text = text;
		l.scale.set(Math.min(13, (note.width - 2) / (0.62 * text.length)) / LABEL_FONT);
		l.tint = luma(color) > 0.6 ? 0x15130e : 0xffffff;
		l.alpha = note.alpha;
		l.position.set(note.x + (note.width - l.width) / 2, note.y + note.height - l.height - 3);
	}

	render(f: Frame) {
		if (!this.colors || this.destroyed) return;
		if (this.dirtyLayout) this.layout();
		this.lastFrame = f;
		const c = this.colors;
		const { width } = this;
		const top = f.time + f.secondsPerScreen * 1.02;
		const bottom = f.time - 0.02;

		this.lines.reset();
		for (const k of this.keys) {
			if (k.black || k.pitch % 12 !== 0) continue;
			const s = this.lines.next();
			Object.assign(s, { x: k.x, y: 0, width: 1, height: this.hitY, tint: c['line-octave'], alpha: 1 });
		}
		const p = f.view === 'falling' ? this.prepared : null;
		if (p) {
			for (
				let i = f.showBeats ? lowerBound(p.beats, bottom, (b) => b.time) : p.beats.length;
				i < p.beats.length;
				i++
			) {
				const b = p.beats[i];
				if (b.time > top) break;
				const s = this.lines.next();
				Object.assign(s, {
					x: 0,
					y: this.yAt(b.time, f),
					width,
					height: 1,
					tint: b.bar ? c['line-bar'] : c['line-beat'],
					alpha: 1
				});
			}
			for (const t of f.grid ?? []) {
				if (t < bottom || t > top) continue;
				const s = this.lines.next();
				Object.assign(s, { x: 0, y: this.yAt(t, f), width, height: 1, tint: c['line-beat'], alpha: 0.6 });
			}
			for (const ped of f.showPedal ? p.sustain : []) {
				if (ped.end < bottom || ped.start > top) continue;
				const y0 = this.yAt(Math.min(ped.end, top), f);
				const y1 = this.yAt(Math.max(ped.start, bottom), f);
				const band = this.lines.next();
				Object.assign(band, { x: 0, y: y0, width, height: y1 - y0, tint: c.pedal, alpha: PEDAL_ALPHA });
				if (ped.start < bottom) continue;
				const edge = this.lines.next();
				Object.assign(edge, { x: 0, y: y1 - 2, width, height: 2, tint: c.pedal, alpha: 0.6 });
			}
		}
		this.lines.hideRest();

		this.notes.reset();
		this.labels.reset();
		if (p) {
			const [lo, hi] = this.range;
			const end = lowerBound(p.notes, top);
			for (let i = lowerBound(p.notes, bottom - p.maxDuration); i < end; i++) {
				const n = p.notes[i];
				if (n.end < bottom) continue;
				const outside = n.pitch < lo || n.pitch > hi;
				const k = this.keyByPitch[Math.min(hi, Math.max(lo, n.pitch))];
				if (!k) continue;
				const s = this.notes.next();
				const y0 = this.yAt(n.end, f);
				const y1 = this.yAt(n.start, f);
				const inset = k.black ? 0 : k.w * 0.06;
				s.x = k.x + inset;
				s.y = y0;
				s.width = Math.max(RADIUS * 2, k.w - inset * 2);
				s.height = Math.max(RADIUS * 2, y1 - y0 - 1);
				const selected = f.selection?.has(n.index);
				s.tint = selected ? c.selection : this.partColor(n.part);
				s.alpha = outside ? 0.25 : f.dimParts.includes(n.part) ? 0.35 : 1;
				if (f.showNoteNames && s.height >= 18 && s.width >= 10)
					this.label(n.finger ? String(n.finger) : pitchClassName(n.pitch), s, s.tint as number);
			}
		}
		this.stats.visibleNotes = this.notes.count;
		this.stats.pool = this.notes.size;
		this.notes.hideRest();
		this.labels.hideRest();

		this.overlay.reset();
		if (f.loop) {
			const [a, b] = f.loop;
			const ya = this.yAt(a, f);
			const yb = this.yAt(b, f);
			const band = this.overlay.next();
			Object.assign(band, { x: 0, y: yb, width, height: ya - yb, tint: c.loop, alpha: 0.07 });
			for (const y of [ya, yb]) {
				const line = this.overlay.next();
				Object.assign(line, { x: 0, y: y - 1, width, height: 2, tint: c.loop, alpha: 1 });
			}
		}
		if (f.marquee) {
			const { t0, t1, p0, p1 } = f.marquee;
			const k0 = this.keyByPitch[Math.max(this.range[0], Math.min(p0, p1))];
			const k1 = this.keyByPitch[Math.min(this.range[1], Math.max(p0, p1))];
			if (k0 && k1) {
				const y0 = this.yAt(Math.max(t0, t1), f);
				const y1 = this.yAt(Math.min(t0, t1), f);
				const m = this.overlay.next();
				Object.assign(m, {
					x: k0.x,
					y: y0,
					width: k1.x + k1.w - k0.x,
					height: y1 - y0,
					tint: c.selection,
					alpha: 0.12
				});
			}
		}
		const split = f.split == null ? undefined : this.keyByPitch[f.split];
		this.splitHandle.visible = !!split;
		if (split) {
			const line = this.overlay.next();
			Object.assign(line, { x: split.x - 1, y: 0, width: 2, height: this.hitY, tint: c.hitline, alpha: 1 });
			const label = `L · ${noteName(split.pitch)} · R`;
			if (this.splitLabel.text !== label) this.splitLabel.text = label;
			const w = this.splitLabel.width + 20;
			const h = 28;
			Object.assign(this.splitPill, { width: w, height: h, tint: c.hitline });
			this.splitLabel.tint = c['roll-bg'];
			this.splitLabel.position.set(10, (h - this.splitLabel.height) / 2);
			this.splitHandle.position.set(
				Math.min(width - w - 4, Math.max(4, split.x - w / 2)),
				Math.round(this.hitY * 0.35)
			);
		}
		this.overlay.hideRest();

		for (const [pitch, s] of this.keySprites) {
			const k = this.keyByPitch[pitch]!;
			s.tint = this.keyTint(pitch, f.keys.get(pitch), k.black ? c['key-black'] : c['key-white']);
		}

		this.app.render();
	}

	destroy() {
		this.destroyed = true;
		if (!this.ready) return;
		this.observer?.disconnect();
		this.app.destroy({ removeView: true }, { children: true, texture: true });
	}
}
