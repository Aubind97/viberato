import type { Snap } from './core/edit';
import { SNAPS } from './core/edit';
import type { Mode, Sensitivity, WrongNotes } from './core/practice';
import type { View } from './core/renderer';
import type { Brush, Tool } from './editor-gestures';
import { t, type TKey } from './i18n';
import type { ThemeChoice } from './theme';

/** Segmented-control options whose labels live at `${prefix}.${value}` in the dictionary. */
const opts = <T extends string>(values: readonly T[], prefix: string) =>
	values.map((value) => ({ value, label: t(`${prefix}.${value}` as TKey) }));

export type Hands = 'left' | 'both' | 'right';

export const modeOptions = opts<Mode>(['listen', 'wait', 'playAlong'], 'practice.modes');
export const handOptions = opts<Hands>(['left', 'both', 'right'], 'parts');
export const sensitivityOptions = opts<Sensitivity>(['relaxed', 'normal', 'strict'], 'sensitivity');
export const wrongNotesOptions = opts<WrongNotes>(['alert', 'force'], 'wrongNotes');
export const viewOptions = opts<View>(['falling', 'sheet', 'mixed'], 'settings.views').map((o) => ({
	...o,
	icon: o.value
}));
/** Badge icon per exercise category. */
export const CATEGORY_ICONS = {
	fiveFinger: 'hand',
	scales: 'scale',
	arpeggios: 'arpeggio',
	chords: 'library'
} as const;
export const themeOptions = opts<ThemeChoice>(['system', 'light', 'dark'], 'settings.themes');
export const timelineOptions = opts<'detailed' | 'simple'>(['detailed', 'simple'], 'settings.timelineStyles');
export const partOptions = opts(['1', '2', '0'], 'part');
export const snapOptions = opts<Snap>(SNAPS, 'editor.snaps');

const TOOL_ICONS = { pan: 'hand', select: 'select', pencil: 'pencil', erase: 'eraser' } as const;
export const toolOptions = opts<Tool>(['pan', 'select', 'pencil', 'erase'], 'editor.tools').map((o) => ({
	...o,
	icon: TOOL_ICONS[o.value as keyof typeof TOOL_ICONS]
}));
export const brushOptions = opts<Brush | 'split'>(['left', 'right', 'ignore', 'split'], 'editor.tools').map(
	(o) => ({ ...o, icon: o.value === 'split' ? ('split' as const) : ('brush' as const) })
);
