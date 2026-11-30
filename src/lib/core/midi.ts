import { Midi } from '@tonejs/midi';
import { guessHands } from './hands';
import { CC, PART, SCHEMA_VERSION, endTick, ulid, type Control, type Note, type Score } from './score';

const KEPT_CC = [CC.sustain, CC.sostenuto, CC.soft];
const MIDDLE_C = 60;
const GENERIC_NAME = /^(untitled|track\s*\d*|sequence\s*\d*|)$/i;

/**
 * MIDI text has no declared encoding and @tonejs/midi reads it as Latin-1. Re-decode as UTF-8;
 * anything else (e.g. Windows-1251) can't be identified reliably, so it falls back.
 */
export function metaText(raw: string | undefined, fallback: string): string {
	const text = raw?.trim() ?? '';
	if (GENERIC_NAME.test(text)) return fallback;
	if (/^[\x20-\x7e]*$/.test(text)) return text;
	try {
		const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim() || fallback;
	} catch {
		return fallback;
	}
}
const toMidiValue = (v: number) => Math.round(v * 127);

export function importMidi(bytes: ArrayBuffer | Uint8Array, fallbackTitle: string): Score {
	const midi = new Midi(bytes);
	const { header } = midi;
	const tracks: Score['tracks'] = [];
	const notes: Note[] = [];
	const controls: Control[] = [];
	const melodic: { index: number; notes: Note[] }[] = [];

	for (const t of midi.tracks) {
		const cc = KEPT_CC.flatMap((n) =>
			(t.controlChanges[n] ?? []).map((c) => ({ ticks: c.ticks, value: c.value, number: n }))
		);
		if (!t.notes.length && !cc.length) continue;
		const index = tracks.length;
		tracks.push({
			name: metaText(t.name, `Track ${index + 1}`),
			instrument: t.instrument.name,
			channel: t.channel
		});
		const drums = t.instrument.percussion || t.channel === 9;
		const trackNotes = t.notes.map((n) => ({
			tick: n.ticks,
			durationTicks: Math.max(1, n.durationTicks),
			pitch: n.midi,
			velocity: toMidiValue(n.velocity),
			part: PART.ignore as number,
			track: index
		}));
		if (!drums && trackNotes.length) melodic.push({ index, notes: trackNotes });
		notes.push(...trackNotes);
		for (const c of cc)
			controls.push({ tick: c.ticks, controller: c.number, value: toMidiValue(c.value), track: index });
	}

	// Guess hands: one melodic track holds both hands, several go whole by average pitch.
	if (melodic.length === 1) guessHands(melodic[0].notes);
	else
		for (const { notes: ns } of melodic) {
			const part = ns.reduce((s, n) => s + n.pitch, 0) / ns.length < MIDDLE_C ? PART.left : PART.right;
			for (const n of ns) n.part = part;
		}

	const end = endTick({ notes, controls });
	const markers = header.meta
		.filter((m) => m.type === 'marker' || m.type === 'cuePoint')
		.sort((a, b) => a.ticks - b.ticks);
	const now = Date.now();
	return {
		id: ulid(now),
		title: metaText(header.name, fallbackTitle),
		composer: '',
		difficulty: 0,
		ppq: header.ppq,
		tracks,
		tempos: header.tempos.map((t) => ({ tick: t.ticks, bpm: t.bpm })),
		timeSignatures: header.timeSignatures.map((s) => ({
			tick: s.ticks,
			numerator: s.timeSignature[0],
			denominator: s.timeSignature[1]
		})),
		keySignatures: header.keySignatures.map((k) => ({ tick: k.ticks, key: k.key, scale: k.scale })),
		sections: markers
			.map((m, i) => ({
				id: ulid(now),
				name: metaText(m.text, ''),
				startTick: m.ticks,
				endTick: markers[i + 1]?.ticks ?? end
			}))
			.filter((s) => s.name && s.endTick > s.startTick),
		notes,
		controls,
		createdAt: now,
		updatedAt: now,
		schemaVersion: SCHEMA_VERSION
	};
}

export function exportMidi(score: Score): Uint8Array {
	const midi = new Midi();
	midi.fromJSON({
		header: {
			name: score.title,
			ppq: score.ppq,
			meta: score.sections.map((s) => ({ type: 'marker', text: s.name, ticks: s.startTick })),
			tempos: score.tempos.map((t) => ({ ticks: t.tick, bpm: t.bpm })),
			timeSignatures: score.timeSignatures.map((s) => ({
				ticks: s.tick,
				timeSignature: [s.numerator, s.denominator]
			})),
			keySignatures: score.keySignatures.map((k) => ({ ticks: k.tick, key: k.key, scale: k.scale }))
		},
		tracks: score.tracks.map((t, i) => ({
			name: t.name,
			channel: t.channel,
			instrument: { number: 0, name: t.instrument, family: 'piano' },
			notes: score.notes
				.filter((n) => n.track === i)
				.map((n) => ({
					midi: n.pitch,
					ticks: n.tick,
					durationTicks: n.durationTicks,
					velocity: n.velocity / 127
				})),
			controlChanges: Object.fromEntries(
				KEPT_CC.map((num) => [
					num,
					score.controls
						.filter((c) => c.track === i && c.controller === num)
						.map((c) => ({ number: num, ticks: c.tick, value: c.value / 127 }))
				])
			),
			pitchBends: []
		}))
	} as unknown as Parameters<Midi['fromJSON']>[0]);
	return midi.toArray();
}
