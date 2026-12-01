<script lang="ts">
	let { level, max, label }: { level: number; max: number; label: string } = $props();
</script>

<span class="flex gap-0.5" role="img" aria-label={label}>
	{#each Array.from({ length: max }, (_, i) => i + 1) as l (l)}
		<span class="size-2 rounded-full {l <= level ? 'bg-accent' : 'bg-surface-2'}"></span>
	{/each}
</span>
