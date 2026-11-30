import { WebMidi, type Input } from 'webmidi';
import { inputs } from '#lib/core/input.ts';
import { db, type DeviceProfile } from '#lib/db.ts';
import { t } from '#lib/i18n.ts';
import { PIANO_RANGE } from '#lib/instruments/piano.ts';
import { localPrefs } from '#lib/prefs.svelte.ts';
import { toast } from '#lib/toasts.svelte.ts';

type MidiStatus = 'idle' | 'unsupported' | 'denied' | 'ready';

export const midi = $state({
	status: 'idle' as MidiStatus,
	inputs: [] as string[],
	outputs: [] as string[],
	profiles: {} as Record<string, DeviceProfile>
});

const attached = new WeakSet<Input>();

function attach(input: Input) {
	if (attached.has(input)) return;
	attached.add(input);
	const source = input.name;
	input.addListener('noteon', (e) =>
		inputs.emit({ type: 'on', pitch: e.note.number, velocity: e.note.rawAttack, source })
	);
	input.addListener('noteoff', (e) => inputs.emit({ type: 'off', pitch: e.note.number, source }));
	input.addListener('controlchange', (e) => {
		if (e.controller.number === 64) inputs.emit({ type: 'pedal', down: (e.rawValue ?? 0) >= 64, source });
	});
}

// Linux (ALSA) always exposes a loopback port; it is not a keyboard.
const isVirtual = (name: string) => /midi through/i.test(name);

function refresh() {
	const real = <T extends { name: string }>(ports: T[]) => ports.filter((p) => !isVirtual(p.name));
	midi.inputs = real(WebMidi.inputs).map((i) => i.name);
	midi.outputs = real(WebMidi.outputs).map((o) => o.name);
	real(WebMidi.inputs).forEach(attach);
}

export async function enableMidi(): Promise<void> {
	if (midi.status === 'ready') return;
	if (!('requestMIDIAccess' in navigator)) {
		midi.status = 'unsupported';
		return;
	}
	try {
		await WebMidi.enable();
	} catch {
		midi.status = 'denied';
		return;
	}
	midi.status = 'ready';
	for (const p of await db.devices.toArray()) midi.profiles[p.name] = p;
	refresh();
	WebMidi.addListener('connected', (e) => {
		refresh();
		if (e.port.type === 'input' && !isVirtual(e.port.name))
			toast(t('devices.plugged', { name: e.port.name }), 'success');
	});
	WebMidi.addListener('disconnected', (e) => {
		refresh();
		if (e.port.type !== 'input' || isVirtual(e.port.name)) return;
		toast(t('devices.unpluggedToast', { name: e.port.name }), 'warning');
		inputs.emit({ type: 'unplugged', source: e.port.name });
	});
}

export const activeInput = () => midi.inputs[0] ?? null;

export function profile(name: string): DeviceProfile {
	return midi.profiles[name] ?? { name, range: null, playMyNotes: false };
}

export async function saveProfile(p: DeviceProfile) {
	midi.profiles[p.name] = p;
	await db.devices.put($state.snapshot(p));
}

/** The playable range: the active keyboard's calibration, else a full piano. */
export function playableRange(): [number, number] {
	const name = activeInput();
	return (name && profile(name).range) || PIANO_RANGE;
}

export const playMyNotes = (source: string) => profile(source).playMyNotes;

export function midiOutput() {
	const name = localPrefs.midiOut;
	return name ? WebMidi.getOutputByName(name) : undefined;
}
