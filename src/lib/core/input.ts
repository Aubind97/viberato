/** What every input source (MIDI, touch, later microphone) emits. Instrument-agnostic: pitch is a MIDI number. */
export type InputEvent =
	| { type: 'on'; pitch: number; velocity: number; source: string }
	| { type: 'off'; pitch: number; source: string }
	| { type: 'pedal'; down: boolean; source: string }
	| { type: 'unplugged'; source: string };

type Listener = (e: InputEvent) => void;

export class InputHub {
	private listeners = new Set<Listener>();
	emit(e: InputEvent) {
		for (const l of this.listeners) l(e);
	}
	on(l: Listener): () => void {
		this.listeners.add(l);
		return () => this.listeners.delete(l);
	}
}

export const inputs = new InputHub();
