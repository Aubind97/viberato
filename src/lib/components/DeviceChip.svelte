<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '#lib/i18n.ts';
	import { activeInput } from '#lib/inputs/midi.svelte.ts';
	import Icon from './Icon.svelte';

	let { compact = false }: { compact?: boolean } = $props();
	const name = $derived(activeInput());
	const label = $derived(name ?? t('devices.chipTouch'));
	const dot = $derived(name ? 'bg-success' : 'bg-muted/50');
</script>

{#if compact}
	<a href={resolve('/devices')} class="relative icon-btn" title={label} aria-label={label}>
		<Icon name={name ? 'devices' : 'touch'} size={18} />
		<span
			class="absolute top-0.5 right-0.5 size-2.5 rounded-full ring-2 ring-sidebar {dot}"
			aria-hidden="true"
		></span>
	</a>
{:else}
	<a
		href={resolve('/devices')}
		class="inline-flex h-10 max-w-full items-center gap-2 rounded-full border border-border bg-surface px-3 text-sm font-semibold"
		title={label}
	>
		<span class="size-2.5 shrink-0 rounded-full {dot}" aria-hidden="true"></span>
		<Icon name={name ? 'devices' : 'touch'} size={18} />
		<span class="truncate">{label}</span>
	</a>
{/if}
