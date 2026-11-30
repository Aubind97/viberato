import { PART, type Note } from './score';

const ONSET_TICKS = 10; // notes this close start "together"
const ONE_HAND_GAP = 5; // a chord with no gap wider than this belongs to one hand

/**
 * Guesses left/right for a single track holding both hands. Notes starting together are split at
 * their widest pitch gap; single notes go to the hand whose last notes were closest, so a bass
 * line that climbs above middle C stays in the left hand.
 */
export function guessHands(notes: Note[]): void {
	const sorted = [...notes].sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
	let lastLeft = 48;
	let lastRight = 72;
	for (let i = 0; i < sorted.length;) {
		let j = i + 1;
		while (j < sorted.length && sorted[j].tick - sorted[i].tick <= ONSET_TICKS) j++;
		const group = sorted.slice(i, j); // ascending pitch
		i = j;

		let cut = 0; // index of the first right-hand note
		let gap = 0;
		for (let k = 1; k < group.length; k++) {
			const g = group[k].pitch - group[k - 1].pitch;
			if (g > gap) [gap, cut] = [g, k];
		}
		if (group.length === 1 || gap <= ONE_HAND_GAP) {
			const mean = group.reduce((s, n) => s + n.pitch, 0) / group.length;
			cut = Math.abs(mean - lastLeft) < Math.abs(mean - lastRight) ? group.length : 0;
		}

		group.forEach((n, k) => (n.part = k < cut ? PART.left : PART.right));
		if (cut > 0) lastLeft = group[cut - 1].pitch;
		if (cut < group.length) lastRight = group[cut].pitch;
	}
}
