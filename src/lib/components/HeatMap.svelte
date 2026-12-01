<script lang="ts">
	import type { Prepared } from '#lib/core/prepare.ts';
	import type { BarHeat } from '#lib/core/scoring.ts';
	import { drawMinimap } from '#lib/minimap.ts';
	import { onThemeChange } from '#lib/theme.ts';
	import HeatBars from './HeatBars.svelte';

	let {
		prepared,
		heat,
		duration,
		class: cls = 'h-24'
	}: { prepared: Prepared | null; heat: BarHeat[]; duration: number; class?: string } = $props();
	let canvas = $state<HTMLCanvasElement>();

	$effect(() => {
		if (!canvas || !prepared) return;
		const c = canvas;
		const p = prepared;
		drawMinimap(c, p);
		const ro = new ResizeObserver(() => drawMinimap(c, p));
		ro.observe(c);
		const off = onThemeChange(() => requestAnimationFrame(() => drawMinimap(c, p)));
		return () => {
			ro.disconnect();
			off();
		};
	});
</script>

<div class="relative overflow-hidden rounded-xl bg-surface-2 {cls}">
	{#if prepared}<canvas bind:this={canvas} class="absolute inset-0 size-full opacity-80"></canvas>{/if}
	<HeatBars {heat} {duration} />
</div>
