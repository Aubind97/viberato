<script lang="ts">
	import { Slider } from 'bits-ui';

	let {
		value = $bindable(),
		min = 0,
		max = 1,
		step = 0.01,
		label,
		format = (v: number) => `${Math.round(v * 100)}%`
	}: {
		value: number;
		min?: number;
		max?: number;
		step?: number;
		label: string;
		format?: (v: number) => string;
	} = $props();
</script>

<div class="flex items-center gap-3">
	<span class="w-28 shrink-0 text-sm text-muted">{label}</span>
	<Slider.Root
		type="single"
		bind:value
		{min}
		{max}
		{step}
		class="relative flex h-8 flex-1 touch-none items-center select-none"
	>
		<span class="relative h-1.5 w-full grow overflow-hidden rounded-full bg-surface-2">
			<Slider.Range class="absolute h-full bg-ink" />
		</span>
		<Slider.Thumb
			index={0}
			aria-label={label}
			class="block size-6 rounded-full border-2 border-ink bg-accent shadow focus-visible:outline-2"
		/>
	</Slider.Root>
	<span class="w-12 shrink-0 text-right font-mono text-xs">{format(value)}</span>
</div>
