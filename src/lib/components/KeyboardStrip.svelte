<script lang="ts">
	import { t } from '#lib/i18n.ts';
	import { BLACK_HEIGHT, PIANO_RANGE, keyLayout } from '#lib/instruments/piano.ts';

	let { range = null, pressed = null }: { range?: [number, number] | null; pressed?: number | null } =
		$props();
	const W = 1040;
	const H = 90;
	const keys = keyLayout(PIANO_RANGE, W);
	const inRange = (p: number) => !range || (p >= range[0] && p <= range[1]);
	const fill = (p: number, black: boolean) =>
		p === pressed
			? 'var(--key-pressed)'
			: !inRange(p)
				? 'var(--surface-2)'
				: black
					? 'var(--key-black)'
					: 'var(--key-white)';
</script>

<svg
	viewBox="0 0 {W} {H}"
	class="w-full rounded-lg border border-border"
	role="img"
	aria-label={t('devices.keyboard')}
>
	{#each keys.filter((k) => !k.black) as k (k.pitch)}
		<rect
			x={k.x}
			y="0"
			width={k.w}
			height={H}
			fill={fill(k.pitch, false)}
			stroke="var(--key-edge)"
			stroke-width="1"
		/>
	{/each}
	{#each keys.filter((k) => k.black) as k (k.pitch)}
		<rect
			x={k.x}
			y="0"
			width={k.w}
			height={H * BLACK_HEIGHT}
			rx="1.5"
			fill={fill(k.pitch, true)}
			opacity={inRange(k.pitch) ? 1 : 0.35}
		/>
	{/each}
</svg>
