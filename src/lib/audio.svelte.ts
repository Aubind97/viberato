import { CacheStorage, SplendidGrandPiano, type StopFn } from 'smplr';

type Piano = ReturnType<typeof SplendidGrandPiano>;

export const audioState = $state({ loaded: 0, total: 0, ready: false });

let ctx: AudioContext | null = null;
let piano: Piano | null = null;

/** Must first run from a user gesture (Android blocks audio until then). */
export async function ensureAudio(): Promise<void> {
	ctx ??= new AudioContext({ latencyHint: 'interactive' });
	if (ctx.state !== 'running') await ctx.resume();
	piano ??= SplendidGrandPiano(ctx, {
		storage: CacheStorage(),
		onLoadProgress: ({ loaded, total }) => Object.assign(audioState, { loaded, total })
	});
	void piano.ready.then(() => (audioState.ready = true));
}

export const audio = {
	/** Plays a note `delay` seconds from now. */
	play(pitch: number, velocity: number, delay: number, duration: number | null): StopFn | undefined {
		if (!ctx || !piano || velocity <= 0) return;
		return piano.start({
			note: pitch,
			velocity: Math.min(127, velocity),
			time: ctx.currentTime + Math.max(0, delay),
			duration
		});
	},
	stopAll() {
		piano?.stop();
	},
	click(delay: number, accent: boolean, volume: number) {
		if (!ctx) return;
		const at = ctx.currentTime + Math.max(0, delay);
		const osc = new OscillatorNode(ctx, { frequency: accent ? 1760 : 1320 });
		const gain = new GainNode(ctx, { gain: 0 });
		gain.gain.setValueAtTime(0.5 * volume, at);
		gain.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
		osc.connect(gain).connect(ctx.destination);
		osc.start(at);
		osc.stop(at + 0.07);
	}
};
