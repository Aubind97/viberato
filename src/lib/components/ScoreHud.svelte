<script lang="ts">
	import type { RunStats } from '#lib/core/scoring.ts';
	import { t } from '#lib/i18n.ts';

	let { run }: { run: RunStats } = $props();
	const tone = $derived(
		run.last === 'miss' || run.last === 'wrong' ? 'text-danger' : run.last === 'perfect' ? 'text-success' : ''
	);
</script>

<div
	class="flex items-center gap-4 rounded-full border border-border bg-surface/90 px-4 py-1.5 shadow-sm backdrop-blur"
	aria-live="off"
>
	<span class="font-mono text-lg font-semibold tabular-nums">{run.score.toLocaleString()}</span>
	<span class="flex items-baseline gap-1 text-sm">
		<span class="rounded-md bg-accent px-1.5 font-mono font-bold text-accent-ink">×{run.multiplier}</span>
		<span class="font-mono tabular-nums">{run.combo}</span>
		<span class="text-muted">{t('score.combo')}</span>
	</span>
	<span class="font-mono text-sm text-muted tabular-nums">{Math.round(run.mastery * 100)}%</span>
	{#if run.last}
		<span class="w-16 text-sm font-semibold {tone}">{t(`score.grades.${run.last}`)}</span>
	{/if}
</div>
