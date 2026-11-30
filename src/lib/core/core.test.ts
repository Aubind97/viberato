import { readFileSync } from 'node:fs';
import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vite-plus/test';
import { decodeControls, decodeNotes, encodeControls, encodeNotes, fromBase64, toBase64 } from './codec';
import { exportMidi, importMidi, metaText } from './midi';
import { CC, PART } from './score';
import { bars, tempoMap } from './tempo';
import { asSample } from '../sample';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

describe('tempo map', () => {
	it('defaults to 120 bpm', () => {
		const m = tempoMap(480, []);
		expect(m.toSeconds(480)).toBeCloseTo(0.5);
		expect(m.toTick(1)).toBeCloseTo(960);
	});

	it('honours tempo changes both ways', () => {
		const m = tempoMap(480, [
			{ tick: 0, bpm: 120 },
			{ tick: 960, bpm: 60 }
		]);
		expect(m.toSeconds(960)).toBeCloseTo(1);
		expect(m.toSeconds(1440)).toBeCloseTo(2);
		expect(m.toTick(2)).toBeCloseTo(1440);
		expect(m.bpmAt(1000)).toBe(60);
	});
});

describe('bars', () => {
	it('restarts the grid on signature change and uses the denominator', () => {
		const b = bars(
			480,
			[
				{ tick: 0, numerator: 4, denominator: 4 },
				{ tick: 3840, numerator: 6, denominator: 8 }
			],
			6000
		);
		expect(b.map((x) => x.tick)).toEqual([0, 1920, 3840, 5280]);
		expect(b[2].beatTicks).toBe(240);
	});
});

describe('codec', () => {
	it('round-trips notes and controls through gzip + base64', async () => {
		const notes = [
			{ tick: 960, durationTicks: 240, pitch: 64, velocity: 90, part: PART.right, track: 0 },
			{ tick: 0, durationTicks: 480, pitch: 48, velocity: 70, part: PART.left, track: 1 },
			{ tick: 0, durationTicks: 480, pitch: 60, velocity: 127, part: PART.ignore, track: 2 }
		];
		const blob = fromBase64(toBase64(await encodeNotes(notes)));
		expect(await decodeNotes(blob)).toEqual([notes[1], notes[2], notes[0]]);

		const controls = [{ tick: 10, controller: CC.sustain, value: 127, track: 0 }];
		expect(await decodeControls(await encodeControls(controls))).toEqual(controls);
	});

	it('is much smaller than JSON on a real piece', async () => {
		const score = importMidi(fixture('maple_leaf_rag.mid'), 'x');
		const blob = await encodeNotes(score.notes);
		expect(blob.byteLength).toBeLessThan(JSON.stringify(score.notes).length / 10);
	});
});

describe('midi import', () => {
	it.each(['c_major_scale.mid', 'la_valise_damelie.mid', 'maple_leaf_rag.mid'])('imports %s', (name) => {
		const score = importMidi(fixture(name), name);
		expect(score.notes.length).toBeGreaterThan(0);
		expect(score.ppq).toBeGreaterThan(0);
		expect(score.notes.every((n) => n.part !== PART.ignore)).toBe(true);
		expect(score.notes.every((n) => n.velocity >= 0 && n.velocity <= 127)).toBe(true);
	});

	it('survives a file without tempo, ignores drums, keeps pedal and markers', () => {
		const midi = new Midi();
		midi.header.meta.push({ type: 'marker', text: 'Intro', ticks: 0 });
		const piano = midi.addTrack();
		piano.addNote({ midi: 72, ticks: 0, durationTicks: 480 });
		piano.addNote({ midi: 40, ticks: 480, durationTicks: 480 });
		piano.addCC({ number: 64, ticks: 0, value: 1 });
		const drums = midi.addTrack();
		drums.channel = 9;
		drums.addNote({ midi: 36, ticks: 0, durationTicks: 120 });

		const score = importMidi(midi.toArray(), 'synthetic');
		expect(score.tempos).toEqual([]);
		expect(tempoMap(score.ppq, score.tempos).toSeconds(score.ppq)).toBeCloseTo(0.5);
		const parts = score.notes.map((n) => [n.pitch, n.part]);
		expect(parts).toContainEqual([72, PART.right]);
		expect(parts).toContainEqual([40, PART.left]);
		expect(parts).toContainEqual([36, PART.ignore]);
		expect(score.controls).toEqual([{ tick: 0, controller: CC.sustain, value: 127, track: 0 }]);
		expect(score.sections.map((s) => s.name)).toEqual(['Intro']);
	});

	it('exports back to an equivalent midi', () => {
		const score = importMidi(fixture('la_valise_damelie.mid'), 'x');
		const again = importMidi(exportMidi(score), 'x');
		const key = (n: { tick: number; pitch: number; durationTicks: number }) =>
			`${n.tick}:${n.pitch}:${n.durationTicks}`;
		expect(again.notes.map(key).sort()).toEqual(score.notes.map(key).sort());
		expect(again.tempos).toEqual(score.tempos);
	});
});

describe('sample piece', () => {
	it('imports with fixed metadata and a merge-safe id', () => {
		const s = asSample(
			importMidi(readFileSync(new URL('../../../static/samples/maple_leaf_rag.mid', import.meta.url)), 'x')
		);
		expect(s).toMatchObject({
			id: 'sample-maple-leaf-rag',
			title: 'Maple Leaf Rag',
			composer: 'Scott Joplin'
		});
		expect(s.notes.length).toBeGreaterThan(1000);
	});
});

describe('midi text', () => {
	const latin1 = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));
	it('keeps ASCII, re-decodes UTF-8, falls back on unknown encodings and generic names', () => {
		expect(metaText(' Gymnopédie ', 'f')).toBe('f'); // already-decoded non-UTF-8 bytes
		expect(metaText(latin1('Gymnopédie'), 'f')).toBe('Gymnopédie');
		expect(metaText('Clair de lune', 'f')).toBe('Clair de lune');
		expect(metaText('Untitled', 'f')).toBe('f');
		expect(importMidi(fixture('la_valise_damelie.mid'), 'la_valise_damelie').title).toBe('la_valise_damelie');
	});
});
