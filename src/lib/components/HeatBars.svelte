<script lang="ts">
	import type { BarHeat } from '#lib/core/scoring.ts';

	let { heat, duration }: { heat: BarHeat[]; duration: number } = $props();
	const pct = (t: number) => `${(100 * t) / (duration || 1)}%`;
</script>

{#each heat as h (h.start)}
	<div
		class="absolute inset-y-0 opacity-45"
		style:left={pct(h.start)}
		style:width={pct(h.end - h.start)}
		style:background="color-mix(in oklab, var(--hit) {Math.round(h.value * 100)}%, var(--miss))"
	></div>
{/each}
