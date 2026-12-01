export const PIANO_RANGE: [number, number] = [21, 108];
const BLACK_WIDTH = 0.6; // in white-key units
export const BLACK_HEIGHT = 0.62;

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (pitch: number) => BLACK.has(pitch % 12);

export interface KeyRect {
	pitch: number;
	x: number;
	w: number;
	black: boolean;
}

/**
 * Key layout in pixels for a range, in white-key units: white keys advance by one,
 * black keys are centred on the boundary between their neighbours.
 */
export function keyLayout([lo, hi]: [number, number], width: number): KeyRect[] {
	let whites = 0;
	for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites++;
	const unit = width / Math.max(1, whites);
	const keys: KeyRect[] = [];
	let i = 0;
	for (let p = lo; p <= hi; p++) {
		if (isBlack(p))
			keys.push({ pitch: p, x: (i - BLACK_WIDTH / 2) * unit, w: BLACK_WIDTH * unit, black: true });
		else keys.push({ pitch: p, x: i++ * unit, w: unit, black: false });
	}
	return keys;
}

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const pitchClassName = (pitch: number) => NAMES[pitch % 12];
export const noteName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
