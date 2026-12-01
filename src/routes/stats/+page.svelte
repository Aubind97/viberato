<script lang="ts">
	import { resolve } from '$app/paths';
	import { account, fetchPractice } from '#lib/account.svelte.ts';
	import Badge from '#lib/components/Badge.svelte';
	import Stars from '#lib/components/Stars.svelte';
	import { stars } from '#lib/core/scoring.ts';
	import { CATEGORY_ICONS } from '#lib/options.ts';
	import PracticeCalendar from '#lib/components/PracticeCalendar.svelte';
	import { exerciseById, isExercise } from '#lib/core/exercises.ts';
	import { localDay, practiceStats, type PieceStats, type PracticeEntry } from '#lib/core/stats.ts';
	import { db } from '#lib/db.ts';
	import { t } from '#lib/i18n.ts';
	import { describe } from '#lib/log.ts';

	const today = localDay();
	let entries = $state<PracticeEntry[] | null>(null);
	let error = $state<string | null>(null);
	let titles = $state(new Map<string, string>());

	const stats = $derived(entries && practiceStats(entries, today));
	const hours = (s: number) =>
		s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;

	$effect(() => {
		if (!account.name) return;
		fetchPractice()
			.then(async (e) => {
				entries = e;
				const ids = [...new Set(e.map((x) => x.scoreId))];
				const scores = await db.scores.bulkGet(ids);
				titles = new Map(scores.filter((s) => s !== undefined).map((s) => [s.id, s.title]));
			})
			.catch((e) => (error = describe(e)));
	});
</script>

<svelte:head><title>{t('stats.title')} · {t('app.name')}</title></svelte:head>

<main class="mx-auto w-full max-w-3xl px-6 py-8">
	<h1 class="text-4xl">{t('stats.title')}</h1>

	{#if !account.name}
		<div class="mt-6 flex items-center gap-4 card p-4">
			<p class="flex-1 text-sm">{t('stats.loginRequired')}</p>
			<a class="pill-accent" href={resolve('/settings')}>{t('nav.settings')}</a>
		</div>
	{:else if error}
		<p class="mt-6 text-danger">{t('stats.failed', { error })}</p>
	{:else if stats}
		<div class="mt-6 grid grid-cols-3 gap-3">
			{#each [[t('stats.total'), hours(stats.seconds)], [t('stats.streak'), String(stats.streak)], [t('stats.sessions'), String(stats.sessions)]] as [label, value] (label)}
				<div class="card p-4">
					<p class="label">{label}</p>
					<p class="mt-1 font-mono text-2xl font-semibold">{value}</p>
				</div>
			{/each}
		</div>

		<p class="mt-8 mb-2 label">{t('stats.calendar')}</p>
		<div class="card p-4">
			<PracticeCalendar days={stats.days} {today} />
		</div>

		{@const pieces = stats.pieces.filter((p) => !isExercise(p.scoreId))}
		{@const drills = stats.pieces.filter((p) => isExercise(p.scoreId))}
		<p class="mt-8 mb-2 label">{t('stats.pieces')}</p>
		{#if pieces.length}
			{@render table(pieces, false)}
		{:else}
			<p class="text-muted">{t('stats.empty')}</p>
		{/if}
		{#if drills.length}
			<p class="mt-8 mb-2 label">{t('stats.exercises')}</p>
			{@render table(drills, true)}
		{/if}
	{/if}
</main>

{#snippet table(rows: PieceStats[], exercises: boolean)}
	<div class="overflow-x-auto card">
		<table class="w-full text-sm">
			<thead class="text-left text-muted">
				<tr>
					<th class="p-3 font-medium">{t(exercises ? 'stats.exercise' : 'stats.piece')}</th>
					<th class="p-3 font-medium">{t('stats.time')}</th>
					<th class="p-3 font-medium">{t('stats.bestScore')}</th>
					<th class="p-3 font-medium">{t('stats.mastery')}</th>
					<th class="p-3 font-medium">{t('stats.combo')}</th>
					<th class="p-3 font-medium">{t('stats.lastPlayed')}</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as p (p.scoreId)}
					{@const exercise = exerciseById(p.scoreId)}
					{@const title = exercise?.title ?? titles.get(p.scoreId)}
					<tr class="border-t border-border">
						<td class="p-3 font-semibold">
							{#if title}
								<a class="group flex items-center gap-3" href={resolve('/stats/[id]', { id: p.scoreId })}>
									<Badge
										title={exercise ? exercise.category : title}
										icon={exercise && CATEGORY_ICONS[exercise.category]}
										size={32}
									/>
									<span class="flex flex-col">
										<span class="group-hover:underline">{title}</span>
										{#if exercise}
											<span class="text-xs font-normal text-muted"
												>{t(`exercises.categories.${exercise.category}`)}</span
											>
										{/if}
									</span>
								</a>
							{:else}
								<span class="text-muted">{t('stats.removed')}</span>
							{/if}
						</td>
						<td class="p-3 font-mono">{hours(p.seconds)}</td>
						<td class="p-3 font-mono">{p.bestScore?.toLocaleString() ?? '–'}</td>
						<td class="p-3 font-mono">
							{#if p.bestMastery === null}–{:else}
								<span class="flex flex-col gap-0.5"
									>{Math.round(p.bestMastery * 100)}%<Stars value={stars(p.bestMastery)} size={11} /></span
								>
							{/if}
						</td>
						<td class="p-3 font-mono">{p.maxCombo ?? '–'}</td>
						<td class="p-3 text-muted">{new Date(p.lastPlayed).toLocaleDateString()}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}
