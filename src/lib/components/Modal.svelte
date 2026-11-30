<script lang="ts">
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';

	let {
		open = $bindable(false),
		title,
		children,
		actions
	}: { open: boolean; title: string; children: Snippet; actions?: Snippet } = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-black/40" />
		<Dialog.Content
			class="fixed top-1/2 left-1/2 z-50 w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 card p-6 shadow-xl"
		>
			<Dialog.Title class="mb-3 text-xl font-bold tracking-tight">{title}</Dialog.Title>
			{@render children()}
			{#if actions}<div class="mt-6 flex justify-end gap-2">{@render actions()}</div>{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
