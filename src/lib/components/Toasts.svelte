<script lang="ts">
	import { dismiss, toasts } from '#lib/toasts.svelte.ts';
	import { t as tr } from '#lib/i18n.ts';
	import Icon from './Icon.svelte';

	const dot = { info: 'bg-muted', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' };
</script>

<div
	class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(92vw,24rem)] flex-col gap-2"
	aria-live="polite"
>
	{#each toasts as t (t.id)}
		<div
			class="pointer-events-auto flex items-center gap-3 rounded-2xl bg-inverse px-4 py-3 text-inverse-ink shadow-lg"
		>
			<span class="size-2 shrink-0 rounded-full {dot[t.tone]}"></span>
			<span class="flex-1 text-sm font-medium">{t.text}</span>
			<button
				class="opacity-70 hover:opacity-100"
				onclick={() => dismiss(t.id)}
				aria-label={tr('common.dismiss')}
			>
				<Icon name="x" size={16} />
			</button>
		</div>
	{/each}
</div>
