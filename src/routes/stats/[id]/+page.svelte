<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { account, deletePractice, fetchPractice } from '#lib/account.svelte.ts';
	import Modal from '#lib/components/Modal.svelte';
	import { toast } from '#lib/toasts.svelte.ts';
	import Badge from '#lib/components/Badge.svelte';
	import HeatMap from '#lib/components/HeatMap.svelte';
	import Stars from '#lib/components/Stars.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { exerciseById } from '#lib/core/exercises.ts';
	import { prepare, type Prepared } from '#lib/core/prepare.ts';
	import { barHeat, stars } from '#lib/core/scoring.ts';
	import { addDays, localDay, pieceHeat, practiceStats, type PracticeEntry } from '#lib/core/stats.ts';
	import { loadScore } from '#lib/db.ts';
	import { t, type TKey } from '#lib/i18n.ts';
	import { describe } from '#lib/log.ts';
	import { CATEGORY_ICONS } from '#lib/options.ts';

	const id = page.params.id!;
	const exercise = exerciseById(id);
	const today = localDay();
	let entries = $state<PracticeEntry[] | null>(null);
	let error = $state<string | null>(null);
	let title = $state(exercise?.title ?? '');
	let prepared = $state.raw<Prepared | null>(null);

	const mine = $derived((entries ?? []).filter((e) => e.scoreId === id));
	const totals = $derived(practiceStats(mine, today).pieces[0]);
	const counts = $derived(pieceHeat(mine, id, addDays(today, -30)));
	// Without the score (removed from the library), bars are drawn evenly by index.
	const bars = $derived(
		prepared
			? prepared.beats.filter((b) => b.bar).map((b) => b.time)
			: Array.from({ length: Math.max(0, ...counts.keys()) + 1 }, (_, i) => i)
	);
	const duration = $derived(prepared?.duration ?? bars.length);
	const heat = $derived(barHeat(counts, bars, duration));
	/** What the open confirmation would delete: one session, or the whole piece. */
	let confirm = $state<PracticeEntry | 'all' | null>(null);
	let deleting = $state(false);

	async function remove() {
		const what = confirm;
		if (!what || !entries) return;
		deleting = true;
		try {
			await deletePractice(what === 'all' ? { scoreId: id } : { ids: [what.id] });
			entries = entries.filter((e) => (what === 'all' ? e.scoreId !== id : e.id !== what.id));
			toast(t('stats.deleted'), 'success');
		} catch (e) {
			toast(t('stats.deleteFailed', { error: describe(e) }), 'danger');
		} finally {
			deleting = false;
			confirm = null;
		}
	}

	const hours = (s: number) =>
		s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
	const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

	$effect(() => {
		if (!account.name) return;
		fetchPractice()
			.then((e) => (entries = e))
			.catch((e) => (error = describe(e)));
	});

	$effect(() => {
		void (async () => {
			const s = exercise?.build() ?? (await loadScore(id));
			if (!s) return;
			title = s.title;
			prepared = prepare(s);
		})();
	});
</script>

<svelte:head><title>{title || t('stats.removed')} · {t('stats.title')} · {t('app.name')}</title></svelte:head>

<main class="mx-auto w-full max-w-3xl px-6 py-8">
	<a class="inline-flex items-center gap-1 text-sm text-muted hover:text-ink" href={resolve('/stats')}
		><Icon name="back" size={16} />{t('stats.back')}</a
	>
	<div class="mt-3 flex items-center gap-4">
		<Badge
			title={exercise ? exercise.category : title || '?'}
			icon={exercise && CATEGORY_ICONS[exercise.category]}
			size={48}
		/>
		<div class="min-w-0 flex-1">
			<h1 class="truncate text-3xl">{title || t('stats.removed')}</h1>
			{#if totals?.bestMastery != null}<Stars value={stars(totals.bestMastery)} size={18} />{/if}
			{#if exercise}<p class="text-muted">{t(`exercises.categories.${exercise.category}`)}</p>{/if}
		</div>
		{#if prepared}
			<a class="pill-accent" href={resolve('/practice/[id]', { id })}
				><Icon name="play" size={16} />{t('stats.practise')}</a
			>
		{/if}
	</div>

	{#if !account.name}
		<p class="mt-6 text-sm">{t('stats.loginRequired')}</p>
	{:else if error}
		<p class="mt-6 text-danger">{t('stats.failed', { error })}</p>
	{:else if entries}
		{#if totals}
			<div class="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-6">
				{#each [[t('stats.time'), hours(totals.seconds)], [t('stats.sessions'), String(totals.sessions)], [t('stats.bestScore'), totals.bestScore?.toLocaleString() ?? '—'], [t('stats.mastery'), pct(totals.bestMastery)], [t('stats.combo'), String(totals.maxCombo ?? '—')], [t('stats.lastPlayed'), new Date(totals.lastPlayed).toLocaleDateString()]] as [label, value] (label)}
					<div class="card p-3">
						<p class="text-xs text-muted">{label}</p>
						<p class="mt-1 font-mono font-semibold">{value}</p>
					</div>
				{/each}
			</div>
		{/if}

		<p class="mt-8 mb-2 label">{t('stats.heat')}</p>
		<div class="card p-4">
			<HeatMap {prepared} {heat} {duration} />
			<p class="mt-3 text-sm text-muted">{heat.length ? t('stats.heatLegend') : t('stats.heatEmpty')}</p>
		</div>

		{#if mine.length}
			<div class="mt-8 mb-2 flex items-center justify-between">
				<p class="label">{t('stats.recent')}</p>
				<button class="pill-ghost h-8 text-xs" onclick={() => (confirm = 'all')}
					><Icon name="trash" size={14} />{t('stats.reset')}</button
				>
			</div>
			<div class="overflow-x-auto card">
				<table class="w-full text-sm">
					<thead class="text-left text-muted">
						<tr>
							<th class="p-3 font-medium">{t('stats.date')}</th>
							<th class="p-3 font-medium">{t('stats.mode')}</th>
							<th class="p-3 font-medium">{t('stats.time')}</th>
							<th class="p-3 font-medium">{t('stats.bestScore')}</th>
							<th class="p-3 font-medium">{t('stats.mastery')}</th>
							<th class="w-12"></th>
						</tr>
					</thead>
					<tbody>
						{#each mine.toReversed().slice(0, 20) as e (e.id)}
							<tr class="border-t border-border">
								<td class="p-3">{new Date(e.startedAt).toLocaleDateString()}</td>
								<td class="p-3">{t(`practice.modes.${e.mode}` as TKey)}</td>
								<td class="p-3 font-mono">{hours(e.seconds)}</td>
								<td class="p-3 font-mono">{e.score?.toLocaleString() ?? '—'}</td>
								<td class="p-3 font-mono">
									<span class="flex items-center gap-2"
										>{pct(e.mastery)}{#if e.mastery !== null}<Stars
												value={stars(e.mastery)}
												size={12}
											/>{/if}</span
									>
								</td>
								<td class="pr-2 text-right">
									<button
										class="icon-btn size-8 bg-transparent text-muted hover:text-danger"
										onclick={() => (confirm = e)}
										aria-label={t('stats.deleteSession')}
										title={t('stats.deleteSession')}><Icon name="trash" size={15} /></button
									>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/if}
</main>

<Modal
	bind:open={() => confirm !== null, (v) => !v && (confirm = null)}
	title={confirm === 'all' ? t('stats.reset') : t('stats.deleteSession')}
>
	<p class="text-muted">
		{#if confirm === 'all'}
			{t('stats.resetConfirm', { n: mine.length, title: title || t('stats.removed') })}
		{:else if confirm}
			{t('stats.deleteSessionConfirm', {
				date: new Date(confirm.startedAt).toLocaleDateString(),
				time: hours(confirm.seconds)
			})}
		{/if}
	</p>
	{#snippet actions()}
		<button class="pill-ghost" onclick={() => (confirm = null)}>{t('common.cancel')}</button>
		<button class="pill bg-danger text-white" onclick={remove} disabled={deleting}
			>{t('common.delete')}</button
		>
	{/snippet}
</Modal>
