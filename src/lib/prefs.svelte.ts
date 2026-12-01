import type { Mode, Sensitivity, WrongNotes } from './core/practice';
import type { View } from './core/renderer';

/** `auto`: by mastery when logged in, else by name. */
export type LibrarySort = 'auto' | 'name' | 'mastery' | 'difficulty' | 'duration';
import { PART } from './core/score';
import { db } from './db';
import { watch } from './log';
import type { ThemeChoice } from './theme';

/** Library-wide preferences: exported with the library. */
const DEFAULTS = {
	mode: 'wait' as Mode,
	parts: [PART.right] as number[],
	sensitivity: 'normal' as Sensitivity,
	wrongNotes: 'alert' as WrongNotes,
	speed: 1,
	countIn: false,
	metronome: false,
	metronomeVolume: 0.5,
	repeatRange: true,
	autoHide: true,
	timeline: 'detailed' as 'detailed' | 'simple',
	showBeats: true,
	showPedal: true,
	showNoteNames: true,
	view: 'falling' as View,
	librarySort: 'auto' as LibrarySort,
	/** Mixed view: opacity of the written notes over the duration bars. */
	notesOpacity: 1,
	/** Sheet and mixed views: space notes by time, so the cursor moves at a constant speed. */
	timeSpacing: true,
	secondsPerScreen: 3,
	autoVolume: 0.8,
	guideVolume: 0,
	myVolume: 0.8,
	autoToPiano: true,
	autoToMidi: false,
	theme: 'system' as ThemeChoice
};
export type Prefs = typeof DEFAULTS;

/** Device-local preferences: never exported. */
const LOCAL_DEFAULTS = {
	midiOut: null as string | null
};

export const prefs: Prefs = $state({ ...DEFAULTS });
export const localPrefs: typeof LOCAL_DEFAULTS = $state({ ...LOCAL_DEFAULTS });

export async function loadPrefs() {
	const [p, l] = await Promise.all([db.settings.get('prefs'), db.settings.get('local')]);
	Object.assign(prefs, p?.value ?? {});
	Object.assign(localPrefs, l?.value ?? {});
}

export function persistPrefs() {
	$effect(() => {
		const value = $state.snapshot(prefs);
		void watch('Saving settings', db.settings.put({ key: 'prefs', value }));
	});
	$effect(() => {
		const value = $state.snapshot(localPrefs);
		void watch('Saving device settings', db.settings.put({ key: 'local', value }));
	});
}

export function sanitizePrefs(value: unknown): Partial<Prefs> {
	if (!value || typeof value !== 'object') return {};
	return Object.fromEntries(
		Object.entries(value).filter(([k, v]) => k in DEFAULTS && typeof v === typeof DEFAULTS[k as keyof Prefs])
	);
}
