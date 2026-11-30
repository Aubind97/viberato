<script lang="ts">
	import { Switch } from 'bits-ui';

	let {
		checked = $bindable(false),
		label,
		hint
	}: { checked: boolean; label: string; hint?: string } = $props();
</script>

<label class="flex items-center justify-between gap-4">
	<span>
		<span class="block text-sm font-semibold">{label}</span>
		{#if hint}<span class="block text-xs text-muted">{hint}</span>{/if}
	</span>
	<Switch.Root
		bind:checked
		class="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full bg-surface-2 transition-colors data-[state=checked]:bg-ink"
	>
		<Switch.Thumb
			class="block size-5 translate-x-1 rounded-full bg-surface shadow transition-transform data-[state=checked]:translate-x-6 data-[state=checked]:bg-accent"
		/>
	</Switch.Root>
</label>
