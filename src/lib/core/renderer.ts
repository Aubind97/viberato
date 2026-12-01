import type { Prepared } from './prepare';
import type { Score } from './score';

export type View = 'falling' | 'sheet' | 'mixed';

/** user = pressed by the player, auto = played by the app, expected = waited for. */
export type KeyState = 'user' | 'auto' | 'hit' | 'wrong' | 'expected';

/** Everything a renderer needs for one frame. Renderers never read engine state directly. */
export interface Frame {
	time: number;
	secondsPerScreen: number;
	keys: Map<number, KeyState>;
	dimParts: number[];
	loop: [number, number] | null;
	showBeats: boolean;
	showPedal: boolean;
	showNoteNames: boolean;
	/** Falling notes draw only the keyboard when another view shows the music. */
	view: View;
	/** Mixed view: opacity of the written notes over the duration bars, 0–1. */
	notesOpacity: number;
	/** Sheet and mixed views: x proportional to time instead of printed spacing. */
	timeSpacing: boolean;
	/** Note indices being waited for (Wait mode). */
	expected?: number[];
	selection?: ReadonlySet<number>; // note indices (editor)
	marquee?: { t0: number; t1: number; p0: number; p1: number } | null;
	grid?: number[]; // extra grid lines in seconds (editor snap)
	split?: number | null; // hand split line: notes below this pitch are left hand (editor)
}

export interface Renderer {
	mount(el: HTMLElement): Promise<void>;
	setScore(prepared: Prepared, range: [number, number], score: Score): void;
	render(frame: Frame): void;
	/** Re-reads theme colours. */
	retheme(): void;
	destroy(): void;
}
