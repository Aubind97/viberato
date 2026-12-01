<script lang="ts" generics="T extends string">
	import { ToggleGroup } from 'bits-ui';
	import Icon, { type IconName } from './Icon.svelte';

	let {
		value = $bindable(),
		options,
		label,
		title = false,
		size = 'md'
	}: {
		value: T;
		options: { value: T; label: string; icon?: IconName }[];
		label: string;
		/** Show `label` as a visible heading above the control. */
		title?: boolean;
		size?: 'sm' | 'md';
	} = $props();
</script>

<div>
	{#if title}<p class="mb-2 text-sm font-semibold">{label}</p>{/if}
	<ToggleGroup.Root
		type="single"
		bind:value={() => value, (v) => v && (value = v as T)}
		aria-label={label}
		class="flex bg-surface-2 p-1 {options.some((o) => o.icon) ? 'rounded-2xl' : 'rounded-full'}"
	>
		{#each options as o (o.value)}
			<ToggleGroup.Item
				value={o.value}
				class="flex flex-1 items-center justify-center gap-0.5 px-2 font-semibold whitespace-nowrap text-muted transition-colors data-[state=on]:bg-surface data-[state=on]:text-ink data-[state=on]:shadow-sm {o.icon
					? 'h-12 flex-col rounded-xl text-[11px]'
					: size === 'sm'
						? 'h-8 rounded-full text-xs'
						: 'h-9 rounded-full text-sm'}"
			>
				{#if o.icon}<Icon name={o.icon} size={18} />{/if}{o.label}
			</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>
</div>
