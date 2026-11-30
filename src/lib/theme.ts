/** Renderer colour tokens, read from the active theme's CSS variables. */
export const RENDER_TOKENS = [
	'roll-bg',
	'note-left',
	'note-right',
	'note-ignore',
	'key-white',
	'key-black',
	'key-edge',
	'key-pressed',
	'hit',
	'miss',
	'line-bar',
	'line-beat',
	'line-octave',
	'hitline',
	'loop',
	'pedal',
	'selection'
] as const;

export type RenderColors = Record<(typeof RENDER_TOKENS)[number], number>;

let probe: HTMLElement | undefined;

/** Resolves any CSS colour (hex, oklch, color-mix…) to 0xRRGGBB via the browser. */
function toHex(css: string): number {
	probe ??= Object.assign(document.createElement('div'), { hidden: true });
	if (!probe.isConnected) document.body.append(probe);
	probe.style.color = css;
	const [r, g, b] = getComputedStyle(probe)
		.color.match(/[\d.]+/g)!
		.map(Number);
	return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

export function readRenderColors(): RenderColors {
	const style = getComputedStyle(document.documentElement);
	return Object.fromEntries(
		RENDER_TOKENS.map((t) => [t, toHex(style.getPropertyValue(`--${t}`).trim() || '#f0f')])
	) as RenderColors;
}

export type ThemeChoice = 'system' | 'light' | 'dark';
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

/** Always resolves to a concrete theme on <html>, so each theme is a single CSS block. */
export function applyTheme(choice: ThemeChoice) {
	document.documentElement.dataset.theme = choice === 'system' ? (systemDark() ? 'dark' : 'light') : choice;
	try {
		localStorage.setItem('viberato:theme', choice);
	} catch {}
	window.dispatchEvent(new Event('viberato:theme'));
}

/** Calls `cb` after the theme was applied (renderers re-read their colours). Returns an unsubscribe. */
export function onThemeChange(cb: () => void): () => void {
	window.addEventListener('viberato:theme', cb);
	return () => window.removeEventListener('viberato:theme', cb);
}

/** Badge colour from the title: hue hashed, lightness/chroma fixed by the theme so the letter stays readable. */
export function badgeHue(title: string): number {
	let h = 0;
	for (const ch of title) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
	return h % 360;
}
