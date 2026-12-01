<script lang="ts">
	import { t } from '#lib/i18n.ts';

	let { value, size = 16 }: { value: number; size?: number } = $props();
	const STAR = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z';
</script>

<span class="inline-flex gap-0.5" role="img" aria-label={t('recap.stars', { n: value })}>
	{#each [0, 1, 2, 3, 4] as i (i)}
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
			<path d={STAR} class={i < value ? 'fill-accent' : 'fill-accent/25'} />
		</svg>
	{/each}
</span>
