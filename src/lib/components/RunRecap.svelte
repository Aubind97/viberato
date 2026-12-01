<script lang="ts">
	import type { Prepared } from '#lib/core/prepare.ts';
	import { stars, type BarHeat, type RunStats } from '#lib/core/scoring.ts';
	import { t, type TKey } from '#lib/i18n.ts';
	import HeatMap from './HeatMap.svelte';
	import Icon from './Icon.svelte';
	import Stars from './Stars.svelte';

	let {
		run,
		heat,
		prepared,
		mode,
		sensitivity,
		onAgain,
		onClose
	}: {
		run: RunStats;
		heat: BarHeat[];
		prepared: Prepared;
		mode: string;
		sensitivity: string;
		onAgain: () => void;
		onClose: () => void;
	} = $props();

	const rows = $derived([
		[t('recap.hits'), run.hits],
		[t('recap.misses'), run.misses],
		[t('recap.wrong'), run.wrong],
		[t('recap.bestCombo'), run.maxCombo]
	] as const);
</script>

<div class="w-96 card p-5 shadow-lg" role="dialog" aria-label={t('recap.title')}>
	<div class="flex items-start justify-between">
		<p class="label">{t('recap.title')}</p>
		<button class="-mt-2 -mr-2 icon-btn size-8" onclick={onClose} aria-label={t('recap.close')}
			><Icon name="x" size={16} /></button
		>
	</div>
	<div class="mt-2 flex flex-col items-center gap-1">
		<Stars value={stars(run.mastery)} size={30} />
		<span class="font-mono text-6xl font-semibold tabular-nums">{Math.round(run.mastery * 100)}%</span>
		<span class="text-sm text-muted"
			>{t('recap.accuracy')} · {run.score.toLocaleString()} {t('recap.points')}</span
		>
		<span class="mt-1 flex gap-1.5 text-xs">
			<span class="rounded-full bg-surface-2 px-2.5 py-1 font-semibold"
				>{t(`practice.modes.${mode}` as TKey)}</span
			>
			<span class="rounded-full bg-surface-2 px-2.5 py-1 font-semibold"
				>{t('recap.detection')}: {t(`sensitivity.${sensitivity}` as TKey)}</span
			>
		</span>
	</div>
	<HeatMap {prepared} {heat} duration={prepared.duration} class="mt-4 h-14" />
	<p class="mt-1.5 text-xs text-muted">{t('recap.heatHint')}</p>
	<dl class="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
		{#each rows as [label, value] (label)}
			<dt class="text-muted">{label}</dt>
			<dd class="text-right font-mono tabular-nums">{value}</dd>
		{/each}
	</dl>
	<button class="mt-4 pill-accent w-full" onclick={onAgain}
		><Icon name="restart" size={16} />{t('recap.again')}</button
	>
</div>
