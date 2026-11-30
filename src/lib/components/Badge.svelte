<script lang="ts">
	import { badgeHue } from '#lib/theme.ts';

	let { title, size = 44, vt }: { title: string; size?: number; vt?: string } = $props();
	const letter = $derived(([...title.trim()][0] ?? '?').toUpperCase());
	const hue = $derived(badgeHue(title));
</script>

<span
	class="inline-flex shrink-0 items-center justify-center rounded-xl font-bold text-ink"
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{size * 0.45}px"
	style:background="oklch(var(--badge-l) var(--badge-c) {hue})"
	style:view-transition-name={vt}
	aria-hidden="true">{letter}</span
>
