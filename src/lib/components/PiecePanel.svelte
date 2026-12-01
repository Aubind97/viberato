<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { DropdownMenu } from 'bits-ui';
	import { encodeControls, encodeNotes } from '#lib/core/codec.ts';
	import { toLibraryFile } from '#lib/core/library.ts';
	import { exportMidi } from '#lib/core/midi.ts';
	import type { Score } from '#lib/core/score.ts';
	import { deleteScore, loadScore, saveScore } from '#lib/db.ts';
	import { duration } from '#lib/format.ts';
	import { t } from '#lib/i18n.ts';
	import { download, fileSafe } from '#lib/import.svelte.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import Badge from './Badge.svelte';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';
	import PieceForm from './PieceForm.svelte';

	let { id, onclose }: { id: string; onclose: () => void } = $props();

	let score = $state<Score | null>(null);
	let confirmDelete = $state(false);
	let saveTimer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		void loadScore(id).then((s) => {
			score = s;
		});
		return () => flush();
	});

	function flush() {
		if (!saveTimer || !score) return;
		clearTimeout(saveTimer);
		saveTimer = undefined;
		void saveScore($state.snapshot(score) as Score);
	}

	function changed() {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(flush, 600);
	}

	async function exportJson() {
		const s = $state.snapshot(score!) as Score;
		const stored = { ...s, notes: await encodeNotes(s.notes), controls: await encodeControls(s.controls) };
		download(
			`${fileSafe(s.title)}.viberato.json`,
			JSON.stringify(toLibraryFile([stored])),
			'application/json'
		);
	}

	async function remove() {
		const title = score!.title;
		await deleteScore(id);
		toast(t('piece.deleted', { title }));
		onclose();
	}

	function practise() {
		flush();
		void goto(resolve('/practice/[id]', { id }));
	}
</script>

<aside
	class="fixed inset-0 z-30 flex flex-col overflow-y-auto bg-bg lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:w-[26rem] lg:shrink-0 lg:border-l lg:border-border lg:bg-sidebar"
>
	{#if score}
		<div class="flex items-start gap-4 p-6 pb-4">
			<Badge title={score.title} size={56} vt="badge-{id}" />
			<div class="min-w-0 flex-1">
				<h2 class="truncate text-2xl">{score.title}</h2>
				<p class="text-sm text-muted">
					{score.stats ? duration(score.stats.duration) : ''} · {t('library.notes', {
						n: score.notes.length
					})}
				</p>
			</div>
			<button class="icon-btn" onclick={onclose} aria-label={t('common.close')}
				><Icon name="x" size={18} /></button
			>
		</div>

		<div class="flex gap-2 px-6">
			<button class="pill-accent flex-1" onclick={practise}
				><Icon name="play" size={16} />{t('piece.practise')}</button
			>
			<a class="pill-outline" href={resolve('/edit/[id]', { id })} onclick={flush}>
				<Icon name="pencil" size={16} />{t('piece.edit')}
			</a>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class="icon-btn" aria-label={t('piece.export')}
					><Icon name="download" size={18} /></DropdownMenu.Trigger
				>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class="z-50 min-w-48 card p-1 shadow-lg" sideOffset={6} align="end">
						<DropdownMenu.Item
							class="flex h-10 items-center rounded-lg px-3 text-sm data-highlighted:bg-surface-2"
							onSelect={exportJson}>{t('piece.exportJson')}</DropdownMenu.Item
						>
						<DropdownMenu.Item
							class="flex h-10 items-center rounded-lg px-3 text-sm data-highlighted:bg-surface-2"
							onSelect={() =>
								download(
									`${fileSafe(score!.title)}.mid`,
									exportMidi($state.snapshot(score!) as Score) as BlobPart,
									'audio/midi'
								)}>{t('piece.exportMidi')}</DropdownMenu.Item
						>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
			<button
				class="icon-btn hover:bg-danger/10 hover:text-danger"
				onclick={() => (confirmDelete = true)}
				aria-label={t('piece.delete')}
				title={t('piece.delete')}><Icon name="trash" size={18} /></button
			>
		</div>

		<div class="mt-6 px-6"><PieceForm {score} onchange={changed} /></div>

		<Modal bind:open={confirmDelete} title={t('piece.delete')}>
			<p class="text-muted">{t('piece.deleteConfirm', { title: score.title })}</p>
			{#snippet actions()}
				<button class="pill-ghost" onclick={() => (confirmDelete = false)}>{t('common.cancel')}</button>
				<button class="pill bg-danger text-white" onclick={remove}>{t('piece.delete')}</button>
			{/snippet}
		</Modal>
	{/if}
</aside>
