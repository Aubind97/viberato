<script lang="ts">
	import type { Score } from '#lib/core/score.ts';
	import { t } from '#lib/i18n.ts';
	import { partOptions } from '#lib/options.ts';
	import Icon from './Icon.svelte';
	import Segmented from './Segmented.svelte';

	/** Metadata, tracks → hands and sections of a score. Mutates `score`, then calls `onchange`. */
	let { score, onchange }: { score: Score; onchange: () => void } = $props();

	function trackPart(i: number): string {
		const parts = new Set(score.notes.filter((n) => n.track === i).map((n) => n.part));
		return parts.size === 1 ? String([...parts][0]) : 'mixed';
	}

	function setTrackPart(i: number, part: string) {
		if (part === 'mixed') return;
		for (const n of score.notes) if (n.track === i) n.part = Number(part);
		onchange();
	}
</script>

<section class="flex flex-col gap-3">
	<label class="flex flex-col gap-1">
		<span class="label">{t('piece.title')}</span>
		<input
			class="h-11 rounded-xl border border-border bg-surface px-3"
			bind:value={score.title}
			oninput={onchange}
		/>
	</label>
	<label class="flex flex-col gap-1">
		<span class="label">{t('piece.composer')}</span>
		<input
			class="h-11 rounded-xl border border-border bg-surface px-3"
			bind:value={score.composer}
			oninput={onchange}
		/>
	</label>
	<div class="flex flex-col gap-1">
		<span class="label">{t('piece.difficulty')}</span>
		<div class="flex gap-1">
			{#each [1, 2, 3, 4, 5] as d (d)}
				<button
					class="size-9 rounded-full border border-border text-sm font-semibold {score.difficulty >= d
						? 'bg-ink text-bg'
						: 'bg-surface'}"
					onclick={() => {
						score.difficulty = score.difficulty === d ? 0 : d;
						onchange();
					}}
					aria-label="{t('piece.difficulty')} {d}">{d}</button
				>
			{/each}
		</div>
	</div>
</section>

<section class="mt-6">
	<p class="mb-2 label">{t('piece.tracks')}</p>
	<ul class="flex flex-col gap-2">
		{#each score.tracks as track, i (i)}
			{@const part = trackPart(i)}
			<li class="flex flex-col gap-2 card p-3">
				<div class="flex items-baseline justify-between gap-2">
					<span class="truncate font-semibold">{track.name}</span>
					<span class="shrink-0 text-xs text-muted">{track.instrument}</span>
				</div>
				<Segmented
					size="sm"
					label={track.name}
					options={partOptions}
					bind:value={() => part, (v) => setTrackPart(i, v)}
				/>
			</li>
		{/each}
	</ul>
</section>

<section class="mt-6">
	<p class="mb-2 label">{t('piece.sections')}</p>
	{#if score.sections.length}
		<ul class="flex flex-col gap-1">
			{#each score.sections as s, i (s.id)}
				<li class="flex h-11 items-center gap-2 rounded-xl bg-surface px-3">
					<span class="flex-1 truncate">{s.name}</span>
					<button
						class="text-muted hover:text-danger"
						aria-label={t('piece.delete')}
						onclick={() => {
							score.sections.splice(i, 1);
							onchange();
						}}><Icon name="trash" size={16} /></button
					>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted">{t('piece.noSections')}</p>
	{/if}
</section>
