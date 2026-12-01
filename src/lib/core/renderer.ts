import type { Prepared } from './prepare';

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
	selection?: ReadonlySet<number>; // note indices (editor)
	marquee?: { t0: number; t1: number; p0: number; p1: number } | null;
	grid?: number[]; // extra grid lines in seconds (editor snap)
	split?: number | null; // hand split line: notes below this pitch are left hand (editor)
}

export interface Renderer {
	mount(el: HTMLElement): Promise<void>;
	setScore(prepared: Prepared, range: [number, number]): void;
	render(frame: Frame): void;
	/** Re-reads theme colours. */
	retheme(): void;
	destroy(): void;
}
